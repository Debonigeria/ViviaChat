import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

dotenv.config();

// Initialize Firebase Admin ONLY for ID token verification (no IAM required)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const RECEIPT_SECRET = process.env.WALLET_RECEIPT_SECRET || crypto.randomBytes(32).toString('hex');
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Bounded in-memory stores for idempotency, OTPs, uploads, and live presence
const processedPaymentRefs = new Set<string>();
const otpStore = new Map<string, { hash: string; expiresAt: number; attempts: number }>();
const mediaStore = new Map<string, { buffer: Buffer; mimeType: string; createdAt: number }>();
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

function signReceipt(payload: Record<string, string | number>): string {
  const serialized = Object.keys(payload)
    .sort()
    .map((k) => `${k}=${payload[k]}`)
    .join('&');
  return crypto.createHmac('sha256', RECEIPT_SECRET).update(serialized).digest('hex');
}

function createRateLimiter(maxReq: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.baseUrl}:${ip}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxReq) {
      return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    }
    bucket.count += 1;
    return next();
  };
}

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const token = authHeader.slice(7).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Raw body capture for Paystack/Flutterwave webhook HMAC verification
  app.use(
    express.json({
      limit: '12mb',
      verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  const apiRateLimit = createRateLimiter(120, 60_000);
  const sensitiveRateLimit = createRateLimiter(12, 60_000);

  app.use('/api', apiRateLimit);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'vivid-api' });
  });

  // =========================================================================
  // 1. OTP VERIFICATION ROUTES (Phone / Email)
  // =========================================================================
  app.post('/api/auth/otp/send', sensitiveRateLimit, requireAuth, async (req: AuthRequest, res) => {
    const { target, channel } = req.body as { target?: string; channel?: 'phone' | 'email' };
    if (!target || typeof target !== 'string' || target.trim().length < 5 || target.trim().length > 120) {
      return res.status(400).json({ error: 'Provide a valid phone number or email address.' });
    }
    const cleanTarget = target.trim();
    const code = String(crypto.randomInt(100000, 999999));
    const hash = crypto.createHash('sha256').update(`${req.user!.uid}:${cleanTarget}:${code}`).digest('hex');
    otpStore.set(`${req.user!.uid}:${cleanTarget}`, {
      hash,
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
    });

    // Dispatch via real provider when configured
    if (channel === 'phone' && process.env.TERMII_API_KEY) {
      try {
        const resp = await fetch('https://api.ng.termii.com/api/sms/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: cleanTarget,
            from: process.env.TERMII_SENDER_ID || 'VIVID',
            sms: `Your VIVID verification code is ${code}. Valid for 10 minutes.`,
            type: 'plain',
            channel: 'generic',
            api_key: process.env.TERMII_API_KEY,
          }),
        });
        if (!resp.ok) {
          return res.status(502).json({ error: 'Failed to dispatch SMS OTP via Termii.' });
        }
        return res.json({ sent: true, channel: 'sms', configured: true });
      } catch {
        return res.status(502).json({ error: 'SMS provider network error.' });
      }
    }

    if (channel === 'email' && process.env.RESEND_API_KEY) {
      try {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM || 'VIVID <no-reply@vivid.social>',
            to: [cleanTarget],
            subject: 'Your VIVID verification code',
            text: `Your VIVID verification code is ${code}. It expires in 10 minutes.`,
          }),
        });
        if (!resp.ok) {
          return res.status(502).json({ error: 'Failed to dispatch Email OTP via Resend.' });
        }
        return res.json({ sent: true, channel: 'email', configured: true });
      } catch {
        return res.status(502).json({ error: 'Email provider network error.' });
      }
    }

    return res.status(503).json({
      sent: false,
      configured: false,
      error:
        channel === 'phone'
          ? 'SMS OTP provider (TERMII_API_KEY) is not configured in Secrets. Add TERMII_API_KEY to send live SMS OTPs.'
          : 'Email OTP provider (RESEND_API_KEY) is not configured in Secrets. Add RESEND_API_KEY to send live Email OTPs.',
    });
  });

  app.post('/api/auth/otp/verify', sensitiveRateLimit, requireAuth, (req: AuthRequest, res) => {
    const { target, code } = req.body as { target?: string; code?: string };
    if (!target || !code || typeof target !== 'string' || typeof code !== 'string') {
      return res.status(400).json({ error: 'Target and verification code are required.' });
    }
    const key = `${req.user!.uid}:${target.trim()}`;
    const entry = otpStore.get(key);
    if (!entry) {
      return res.status(400).json({ error: 'No active verification code found. Request a new code.' });
    }
    if (Date.now() > entry.expiresAt) {
      otpStore.delete(key);
      return res.status(400).json({ error: 'Verification code expired.' });
    }
    if (entry.attempts >= 5) {
      otpStore.delete(key);
      return res.status(429).json({ error: 'Too many failed attempts. Request a new code.' });
    }
    entry.attempts += 1;
    const candidateHash = crypto.createHash('sha256').update(`${key}:${code.trim()}`).digest('hex');
    const valid = crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(entry.hash));
    if (!valid) {
      return res.status(400).json({ error: 'Incorrect verification code.' });
    }
    otpStore.delete(key);
    return res.json({ verified: true, target: target.trim() });
  });

  // =========================================================================
  // 2. NIGERIAN PAYMENT GATEWAYS (PAYSTACK & FLUTTERWAVE)
  // =========================================================================
  app.get('/api/payments/gateways', requireAuth, (_req, res) => {
    res.json({
      paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY),
      flutterwaveConfigured: Boolean(process.env.FLUTTERWAVE_SECRET_KEY),
      supportedMethods: ['Card (Visa/Mastercard/Verve)', 'Bank Transfer', 'USSD', 'Mobile Money / OPay'],
    });
  });

  app.post('/api/payments/paystack/initialize', sensitiveRateLimit, requireAuth, async (req: AuthRequest, res) => {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(503).json({
        configured: false,
        error: 'Paystack test key (PAYSTACK_SECRET_KEY) is not configured in Secrets. Add your Paystack sk_test_... key to enable live checkout.',
      });
    }
    const { packageId, coins, amountNgn, email, callbackUrl } = req.body as {
      packageId?: string;
      coins?: number;
      amountNgn?: number;
      email?: string;
      callbackUrl?: string;
    };
    if (!packageId || !coins || !amountNgn || coins <= 0 || amountNgn < 100) {
      return res.status(400).json({ error: 'Invalid coin package parameters.' });
    }
    const customerEmail = (email && email.includes('@') ? email : req.user!.email) || '';
    if (!customerEmail) {
      return res.status(400).json({ error: 'Valid customer email is required by Paystack.' });
    }
    const reference = `VIVID_PS_${req.user!.uid.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    try {
      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: customerEmail,
          amount: Math.round(amountNgn * 100), // kobo
          currency: 'NGN',
          reference,
          callback_url: callbackUrl || process.env.APP_URL || undefined,
          channels: ['card', 'bank', 'ussd', 'bank_transfer'],
          metadata: {
            uid: req.user!.uid,
            packageId,
            coins,
            amountNgn,
          },
        }),
      });
      const json = (await response.json()) as {
        status: boolean;
        message?: string;
        data?: { authorization_url: string; access_code: string; reference: string };
      };
      if (!response.ok || !json.status || !json.data) {
        return res.status(502).json({ error: json.message || 'Paystack initialization failed.' });
      }
      return res.json({
        authorizationUrl: json.data.authorization_url,
        accessCode: json.data.access_code,
        reference: json.data.reference,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to reach Paystack API.' });
    }
  });

  app.post('/api/payments/paystack/verify', sensitiveRateLimit, requireAuth, async (req: AuthRequest, res) => {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return res.status(503).json({ error: 'Paystack test key (PAYSTACK_SECRET_KEY) is not configured.' });
    }
    const { reference, expectedAmountNgn, expectedCoins } = req.body as {
      reference?: string;
      expectedAmountNgn?: number;
      expectedCoins?: number;
    };
    if (!reference || typeof reference !== 'string' || !/^[a-zA-Z0-9_\-]+$/.test(reference)) {
      return res.status(400).json({ error: 'Invalid Paystack transaction reference.' });
    }
    if (processedPaymentRefs.has(`ps:${reference}`)) {
      return res.status(409).json({ error: 'This payment reference has already been credited.' });
    }
    try {
      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const json = (await response.json()) as {
        status: boolean;
        message?: string;
        data?: {
          status: string;
          amount: number;
          currency: string;
          reference: string;
          metadata?: { uid?: string; coins?: number; amountNgn?: number };
        };
      };
      if (!response.ok || !json.status || !json.data) {
        return res.status(502).json({ error: json.message || 'Paystack verification failed.' });
      }
      const tx = json.data;
      if (tx.status !== 'success' || tx.currency !== 'NGN') {
        return res.status(400).json({ error: `Payment status is ${tx.status}. Not credited.` });
      }
      if (tx.metadata?.uid && tx.metadata.uid !== req.user!.uid) {
        return res.status(403).json({ error: 'Transaction ownership mismatch.' });
      }
      const paidNgn = tx.amount / 100;
      if (expectedAmountNgn && paidNgn < expectedAmountNgn) {
        return res.status(400).json({ error: 'Paid amount does not match package price.' });
      }
      const coinsCredited = Number(tx.metadata?.coins || expectedCoins || 0);
      if (coinsCredited <= 0) {
        return res.status(400).json({ error: 'Invalid credited coin amount.' });
      }
      processedPaymentRefs.add(`ps:${reference}`);
      const receiptSig = signReceipt({
        uid: req.user!.uid,
        ref: reference,
        coins: coinsCredited,
        ngn: paidNgn,
      });
      return res.json({
        verified: true,
        gateway: 'paystack',
        reference,
        coinsCredited,
        amountNgn: paidNgn,
        receiptSig,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to verify transaction with Paystack.' });
    }
  });

  app.post('/api/payments/flutterwave/initialize', sensitiveRateLimit, requireAuth, async (req: AuthRequest, res) => {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY;
    if (!secret) {
      return res.status(503).json({
        configured: false,
        error: 'Flutterwave test key (FLUTTERWAVE_SECRET_KEY) is not configured in Secrets. Add your FLWSECK_TEST-... key to enable live checkout.',
      });
    }
    const { packageId, coins, amountNgn, email, name, redirectUrl } = req.body as {
      packageId?: string;
      coins?: number;
      amountNgn?: number;
      email?: string;
      name?: string;
      redirectUrl?: string;
    };
    if (!packageId || !coins || !amountNgn || coins <= 0 || amountNgn < 100) {
      return res.status(400).json({ error: 'Invalid coin package parameters.' });
    }
    const customerEmail = (email && email.includes('@') ? email : req.user!.email) || '';
    if (!customerEmail) {
      return res.status(400).json({ error: 'Valid customer email is required by Flutterwave.' });
    }
    const txRef = `VIVID_FLW_${req.user!.uid.slice(0, 8)}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    try {
      const response = await fetch('https://api.flutterwave.com/v3/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tx_ref: txRef,
          amount: amountNgn,
          currency: 'NGN',
          redirect_url: redirectUrl || process.env.APP_URL || 'https://vivid.social',
          payment_options: 'card,banktransfer,ussd',
          customer: {
            email: customerEmail,
            name: name || 'VIVID Member',
          },
          meta: {
            uid: req.user!.uid,
            packageId,
            coins,
            amountNgn,
          },
          customizations: {
            title: 'VIVID Coin Wallet',
            description: `Purchase ${coins} VIVID Coins`,
          },
        }),
      });
      const json = (await response.json()) as {
        status: string;
        message?: string;
        data?: { link: string };
      };
      if (!response.ok || json.status !== 'success' || !json.data?.link) {
        return res.status(502).json({ error: json.message || 'Flutterwave initialization failed.' });
      }
      return res.json({
        paymentLink: json.data.link,
        txRef,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to reach Flutterwave API.' });
    }
  });

  app.post('/api/payments/flutterwave/verify', sensitiveRateLimit, requireAuth, async (req: AuthRequest, res) => {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY;
    if (!secret) {
      return res.status(503).json({ error: 'Flutterwave test key (FLUTTERWAVE_SECRET_KEY) is not configured.' });
    }
    const { transactionId, txRef, expectedAmountNgn, expectedCoins } = req.body as {
      transactionId?: string;
      txRef?: string;
      expectedAmountNgn?: number;
      expectedCoins?: number;
    };
    const lookupKey = transactionId || txRef;
    if (!lookupKey || typeof lookupKey !== 'string') {
      return res.status(400).json({ error: 'Flutterwave transaction ID or tx_ref is required.' });
    }
    if (processedPaymentRefs.has(`flw:${lookupKey}`)) {
      return res.status(409).json({ error: 'This payment has already been credited.' });
    }
    try {
      const url = transactionId
        ? `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`
        : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef!)}`;
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const json = (await response.json()) as {
        status: string;
        message?: string;
        data?: {
          id: number;
          tx_ref: string;
          status: string;
          amount: number;
          currency: string;
          meta?: { uid?: string; coins?: number };
        };
      };
      if (!response.ok || json.status !== 'success' || !json.data) {
        return res.status(502).json({ error: json.message || 'Flutterwave verification failed.' });
      }
      const tx = json.data;
      if (tx.status !== 'successful' || tx.currency !== 'NGN') {
        return res.status(400).json({ error: `Payment status is ${tx.status}. Not credited.` });
      }
      if (tx.meta?.uid && tx.meta.uid !== req.user!.uid) {
        return res.status(403).json({ error: 'Transaction ownership mismatch.' });
      }
      if (expectedAmountNgn && tx.amount < expectedAmountNgn) {
        return res.status(400).json({ error: 'Paid amount does not match package price.' });
      }
      const coinsCredited = Number(tx.meta?.coins || expectedCoins || 0);
      if (coinsCredited <= 0) {
        return res.status(400).json({ error: 'Invalid credited coin amount.' });
      }
      processedPaymentRefs.add(`flw:${lookupKey}`);
      processedPaymentRefs.add(`flw:${tx.tx_ref}`);
      const receiptSig = signReceipt({
        uid: req.user!.uid,
        ref: tx.tx_ref,
        coins: coinsCredited,
        ngn: tx.amount,
      });
      return res.json({
        verified: true,
        gateway: 'flutterwave',
        reference: tx.tx_ref,
        coinsCredited,
        amountNgn: tx.amount,
        receiptSig,
      });
    } catch {
      return res.status(502).json({ error: 'Unable to verify transaction with Flutterwave.' });
    }
  });

  // Webhooks with cryptographic signature validation
  app.post('/api/webhooks/paystack', (req: Request & { rawBody?: Buffer }, res) => {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    const signature = req.headers['x-paystack-signature'];
    if (!secret || !signature || !req.rawBody) {
      return res.status(401).end();
    }
    const expected = crypto.createHmac('sha512', secret).update(req.rawBody).digest('hex');
    if (signature !== expected) {
      return res.status(401).end();
    }
    return res.status(200).json({ received: true });
  });

  app.post('/api/webhooks/flutterwave', (req, res) => {
    const hash = process.env.FLUTTERWAVE_WEBHOOK_HASH;
    const incomingHash = req.headers['verif-hash'];
    if (!hash || !incomingHash || incomingHash !== hash) {
      return res.status(401).end();
    }
    return res.status(200).json({ received: true });
  });

  // Server-signed wallet receipts for gifts & referral claims
  app.post('/api/wallet/sign-gift', requireAuth, (req: AuthRequest, res) => {
    const { recipientId, giftId, coinValue } = req.body as {
      recipientId?: string;
      giftId?: string;
      coinValue?: number;
    };
    if (!recipientId || !giftId || typeof coinValue !== 'number' || coinValue < 1 || recipientId === req.user!.uid) {
      return res.status(400).json({ error: 'Invalid gift parameters.' });
    }
    const receiptSig = signReceipt({
      sender: req.user!.uid,
      recipient: recipientId,
      giftId,
      coins: coinValue,
      ts: Date.now(),
    });
    return res.json({ receiptSig });
  });

  app.post('/api/wallet/sign-referral', requireAuth, (req: AuthRequest, res) => {
    const { referralId, rewardCoins } = req.body as { referralId?: string; rewardCoins?: number };
    if (!referralId || typeof rewardCoins !== 'number' || rewardCoins < 1 || rewardCoins > 5000) {
      return res.status(400).json({ error: 'Invalid referral claim.' });
    }
    const receiptSig = signReceipt({
      uid: req.user!.uid,
      referralId,
      coins: rewardCoins,
    });
    return res.json({ receiptSig });
  });

  // =========================================================================
  // 3. SECURE MEDIA UPLOADS (Avatars, Covers, Chat Images/Voice/Video)
  // =========================================================================
  const ALLOWED_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'video/mp4',
    'video/webm',
  ]);

  app.post('/api/uploads', requireAuth, (req: AuthRequest, res) => {
    const { dataUrl, mimeType } = req.body as { dataUrl?: string; mimeType?: string };
    if (!dataUrl || typeof dataUrl !== 'string' || !mimeType || !ALLOWED_MIMES.has(mimeType)) {
      return res.status(400).json({ error: 'Unsupported media format.' });
    }
    const base64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const buffer = Buffer.from(base64Part, 'base64');
    if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ error: 'File must be between 1 byte and 8 MB.' });
    }
    const extMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'audio/webm': 'webm',
      'audio/ogg': 'ogg',
      'audio/mp4': 'm4a',
      'video/mp4': 'mp4',
      'video/webm': 'webm',
    };
    const id = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}.${extMap[mimeType]}`;
    const safePath = path.resolve(UPLOAD_DIR, id);
    if (!safePath.startsWith(UPLOAD_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid file path.' });
    }
    fs.writeFileSync(safePath, buffer);
    if (mediaStore.size > 150) {
      const oldestKey = mediaStore.keys().next().value;
      if (oldestKey) mediaStore.delete(oldestKey);
    }
    mediaStore.set(id, { buffer, mimeType, createdAt: Date.now() });
    return res.json({ url: `/api/uploads/${id}`, mimeType, size: buffer.length });
  });

  app.get('/api/uploads/:id', (req, res) => {
    const { id } = req.params;
    if (!/^[a-zA-Z0-9_\.]+$/.test(id)) {
      return res.status(400).end();
    }
    const cached = mediaStore.get(id);
    if (cached) {
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.buffer);
    }
    const safePath = path.resolve(UPLOAD_DIR, id);
    if (!safePath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(safePath)) {
      return res.status(404).end();
    }
    return res.sendFile(safePath);
  });

  // =========================================================================
  // 3B. COARSE IP LOCATION FALLBACK (when iframe/browser GPS is blocked)
  // =========================================================================
  app.get('/api/location/approximate', requireAuth, async (req, res) => {
    try {
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const targetIp = forwarded && !forwarded.startsWith('127.') && forwarded !== '::1' ? forwarded : '';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const url = targetIp ? `https://ipwho.is/${encodeURIComponent(targetIp)}` : 'https://ipwho.is/';
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      const data = (await resp.json()) as {
        success?: boolean;
        city?: string;
        country?: string;
        latitude?: number;
        longitude?: number;
      };
      if (resp.ok && data.success && typeof data.latitude === 'number' && typeof data.longitude === 'number') {
        return res.json({
          city: data.city || 'Lagos',
          country: data.country || 'Nigeria',
          coarseLat: Math.round(data.latitude * 100) / 100,
          coarseLng: Math.round(data.longitude * 100) / 100,
          source: 'ip',
        });
      }
      return res.status(502).json({ error: 'Approximate IP lookup unavailable.' });
    } catch {
      return res.status(502).json({ error: 'Approximate IP lookup timed out.' });
    }
  });

  // =========================================================================
  // 4. VITE MIDDLEWARE (DEV) OR STATIC SERVE (PROD)
  // =========================================================================
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // =========================================================================
  // 5. WEBSOCKET SERVER (Presence, Real-Time Chat, Calls, Live Rooms)
  // =========================================================================
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  interface LiveClient {
    ws: WebSocket;
    uid: string;
    displayName: string;
    rooms: Set<string>;
  }

  const clientsByUid = new Map<string, Set<LiveClient>>();
  const roomMembers = new Map<string, Set<LiveClient>>();

  function broadcastPresence() {
    const onlineUids = Array.from(clientsByUid.keys());
    const payload = JSON.stringify({ type: 'presence:list', onlineUids });
    for (const set of clientsByUid.values()) {
      for (const client of set) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(payload);
        }
      }
    }
  }

  function sendToUid(uid: string, event: Record<string, unknown>) {
    const targets = clientsByUid.get(uid);
    if (!targets) return;
    const msg = JSON.stringify(event);
    for (const c of targets) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(msg);
      }
    }
  }

  function broadcastToRoom(roomKey: string, event: Record<string, unknown>, exclude?: LiveClient) {
    const members = roomMembers.get(roomKey);
    if (!members) return;
    const msg = JSON.stringify(event);
    for (const m of members) {
      if (m !== exclude && m.ws.readyState === WebSocket.OPEN) {
        m.ws.send(msg);
      }
    }
  }

  wss.on('connection', (ws) => {
    let client: LiveClient | null = null;

    ws.on('message', async (raw) => {
      try {
        const data = JSON.parse(raw.toString()) as Record<string, unknown>;
        const type = String(data.type || '');

        if (type === 'auth') {
          const token = String(data.token || '');
          const decoded = await adminAuth.verifyIdToken(token);
          client = {
            ws,
            uid: decoded.uid,
            displayName: String(data.displayName || decoded.name || 'Member'),
            rooms: new Set(),
          };
          if (!clientsByUid.has(client.uid)) {
            clientsByUid.set(client.uid, new Set());
          }
          clientsByUid.get(client.uid)!.add(client);
          ws.send(JSON.stringify({ type: 'auth:ok', uid: client.uid }));
          broadcastPresence();
          return;
        }

        if (!client) {
          ws.send(JSON.stringify({ type: 'error', error: 'Authenticate first.' }));
          return;
        }

        // Chat & Typing & Read Receipts
        if (type === 'chat:message' && typeof data.recipientId === 'string') {
          sendToUid(data.recipientId, {
            type: 'chat:message',
            conversationId: data.conversationId,
            senderId: client.uid,
            message: data.message,
          });
          sendToUid(client.uid, {
            type: 'chat:delivered',
            conversationId: data.conversationId,
            messageId: data.messageId,
          });
        } else if (type === 'chat:typing' && typeof data.recipientId === 'string') {
          sendToUid(data.recipientId, {
            type: 'chat:typing',
            conversationId: data.conversationId,
            senderId: client.uid,
            isTyping: Boolean(data.isTyping),
          });
        } else if (type === 'chat:read' && typeof data.recipientId === 'string') {
          sendToUid(data.recipientId, {
            type: 'chat:read',
            conversationId: data.conversationId,
            readerId: client.uid,
          });
        }

        // 1-to-1 Video & Voice WebRTC Signaling
        else if (
          (type === 'call:invite' ||
            type === 'call:accept' ||
            type === 'call:reject' ||
            type === 'call:end' ||
            type === 'call:offer' ||
            type === 'call:answer' ||
            type === 'call:ice') &&
          typeof data.targetUid === 'string'
        ) {
          sendToUid(data.targetUid, {
            ...data,
            fromUid: client.uid,
            fromName: client.displayName,
          });
        }

        // Live Video Streams & Audio Rooms
        else if (type === 'room:join' && typeof data.roomKey === 'string') {
          const rk = data.roomKey;
          client.rooms.add(rk);
          if (!roomMembers.has(rk)) roomMembers.set(rk, new Set());
          roomMembers.get(rk)!.add(client);
          const count = roomMembers.get(rk)!.size;
          broadcastToRoom(rk, { type: 'room:viewers', roomKey: rk, count, joinedUid: client.uid });
        } else if (type === 'room:leave' && typeof data.roomKey === 'string') {
          const rk = data.roomKey;
          client.rooms.delete(rk);
          const set = roomMembers.get(rk);
          if (set) {
            set.delete(client);
            broadcastToRoom(rk, { type: 'room:viewers', roomKey: rk, count: set.size, leftUid: client.uid });
            if (set.size === 0) roomMembers.delete(rk);
          }
        } else if (
          (type === 'room:comment' ||
            type === 'room:like' ||
            type === 'room:gift' ||
            type === 'room:mic-update' ||
            type === 'room:invite-guest') &&
          typeof data.roomKey === 'string'
        ) {
          broadcastToRoom(data.roomKey, { ...data, senderUid: client.uid, senderName: client.displayName });
        } else if (
          (type === 'room:rtc-offer' || type === 'room:rtc-answer' || type === 'room:rtc-ice') &&
          typeof data.targetUid === 'string'
        ) {
          sendToUid(data.targetUid, { ...data, fromUid: client.uid });
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      if (!client) return;
      const userSet = clientsByUid.get(client.uid);
      if (userSet) {
        userSet.delete(client);
        if (userSet.size === 0) clientsByUid.delete(client.uid);
      }
      for (const rk of client.rooms) {
        const rSet = roomMembers.get(rk);
        if (rSet) {
          rSet.delete(client);
          broadcastToRoom(rk, { type: 'room:viewers', roomKey: rk, count: rSet.size, leftUid: client.uid });
          if (rSet.size === 0) roomMembers.delete(rk);
        }
      }
      broadcastPresence();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VIVID server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
