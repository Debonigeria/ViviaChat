# VIVID — Deployment & Configuration Guide

## 1. Architecture Overview
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 (mobile-first responsive PWA-ready layout with desktop workspace expansion).
- **Backend**: Node.js + Express (`server.ts`) + WebSockets (`ws`) on port `3000` for real-time presence, chat delivery/typing/read receipts, WebRTC video/voice call signaling, live broadcast viewer counters, and server-side Nigerian payment verification.
- **Database & Auth**: Firebase Firestore (`ai-studio-8c042d46-d635-4bf8-a423-a61b58e210b8`) & Firebase Authentication (`gen-lang-client-0944105489`), protected by hardened `firestore.rules`.

## 2. Environment Secrets (Settings -> Secrets or `.env`)
Configure the following server-side variables before enabling live Nigerian payments or SMS/Email OTP dispatch:
- `PAYSTACK_SECRET_KEY`: Paystack secret key (`sk_test_...` for test mode, `sk_live_...` for production).
- `FLUTTERWAVE_SECRET_KEY`: Flutterwave secret key (`FLWSECK_TEST-...` for test mode, `FLWSECK-...` for production).
- `FLUTTERWAVE_WEBHOOK_HASH`: Webhook verification hash configured in Flutterwave Dashboard -> Settings -> Webhooks.
- `TERMII_API_KEY` *(optional)*: Termii API key for Nigerian SMS OTP delivery.
- `RESEND_API_KEY` *(optional)*: Resend API key for Email OTP delivery.
- `APP_URL`: Public Cloud Run / domain URL for payment callback redirects.

## 3. Enabling Email/Password & Phone Auth in Firebase Console
Google Sign-In is pre-enabled. To also enable Email/Password and Phone OTP sign-in natively in Firebase:
1. Open Firebase Console -> Project `gen-lang-client-0944105489` -> **Authentication** -> **Sign-in method**.
2. Enable **Email/Password** and **Phone**.
3. Add your production domain under **Authorized domains**.

## 4. Build & Production Run
```bash
npm install
npm run build
npm start
```
The Express server serves the compiled `dist/` bundle alongside `/api/*` and `/ws` on port `3000`.

## 5. Sample & Admin Access
- Sign in with **`dabocity@gmail.com`** via Google Sign-In to automatically access the **Super Admin Console** (`super_admin`), verify users, manage virtual gifts/coin packs, adjust commission & conversion rates, and approve creator payouts.
- Upon initial admin sign-in, click **"Seed Starter Community"** (or auto-initializes if empty) to populate international creator profiles, live audio rooms, live video stages, virtual gifts, and coin packages in Firestore.
