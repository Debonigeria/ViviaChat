import React, { useState, useEffect } from 'react';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  writeBatch,
  addDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Coins,
  Gem,
  ArrowUpRight,
  CreditCard,
  Copy,
  Check,
  Users,
  Crown,
  Sparkles,
  AlertCircle,
  Loader2,
  Gift,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiRequest } from '../lib/api';
import { GiftSvg } from './GiftArtwork';
import type {
  CoinPackage,
  CreatorWallet,
  GiftItem,
  PlatformSettings,
  PrivateUserInfo,
  PublicProfile,
  ReferralRecord,
  WalletTransaction,
  WithdrawalRequest,
} from '../types';

const NIGERIAN_BANKS = [
  'Access Bank',
  'GTBank (Guaranty Trust)',
  'Zenith Bank',
  'UBA (United Bank for Africa)',
  'First Bank of Nigeria',
  'Kuda Bank',
  'OPay',
  'PalmPay',
  'Moniepoint MFB',
  'Stanbic IBTC',
];

interface WalletAndReferralsProps {
  initialSection: 'wallet' | 'referrals';
  currentUser: PublicProfile;
  privateInfo: PrivateUserInfo | null;
  creatorWallet: CreatorWallet | null;
  coinPackages: CoinPackage[];
  giftsCatalog: GiftItem[];
  settings: PlatformSettings;
}

export function WalletAndReferrals({
  initialSection,
  currentUser,
  privateInfo,
  creatorWallet,
  coinPackages,
  giftsCatalog,
  settings,
}: WalletAndReferralsProps) {
  const [section, setSection] = useState<'coin' | 'creator' | 'giftshop' | 'referrals'>(
    initialSection === 'referrals' ? 'referrals' : 'coin'
  );
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);

  // Payment gateway state
  const [gatewayStatus, setGatewayStatus] = useState<{ paystackConfigured: boolean; flutterwaveConfigured: boolean } | null>(null);
  const [selectedPack, setSelectedPack] = useState<CoinPackage | null>(null);
  const [verifyRefInput, setVerifyRefInput] = useState('');
  const [verifyGateway, setVerifyGateway] = useState<'paystack' | 'flutterwave'>('paystack');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Withdrawal form state
  const [withdrawDiamonds, setWithdrawDiamonds] = useState('');
  const [bankName, setBankName] = useState(privateInfo?.bankName || 'GTBank (Guaranty Trust)');
  const [accountNumber, setAccountNumber] = useState(privateInfo?.bankAccountNumber || '');
  const [accountName, setAccountName] = useState(privateInfo?.bankAccountName || currentUser.displayName);

  // Referral copy state
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setSection(initialSection === 'referrals' ? 'referrals' : 'coin');
  }, [initialSection]);

  useEffect(() => {
    apiRequest<{ paystackConfigured: boolean; flutterwaveConfigured: boolean }>('/api/payments/gateways')
      .then(setGatewayStatus)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const qTx = query(
      collection(db, 'wallet_transactions'),
      where('userId', '==', currentUser.uid)
    );
    const unsubTx = onSnapshot(
      qTx,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WalletTransaction, 'id'>) }));
        list.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
          return tb - ta;
        });
        setTransactions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'wallet_transactions')
    );

    const qW = query(
      collection(db, 'withdrawals'),
      where('creatorId', '==', currentUser.uid)
    );
    const unsubW = onSnapshot(
      qW,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalRequest, 'id'>) }));
        list.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
          return tb - ta;
        });
        setWithdrawals(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'withdrawals')
    );

    const qR = query(
      collection(db, 'referrals'),
      where('referrerId', '==', currentUser.uid)
    );
    const unsubR = onSnapshot(
      qR,
      (snap) => setReferrals(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReferralRecord, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'referrals')
    );

    return () => {
      unsubTx();
      unsubW();
      unsubR();
    };
  }, [currentUser.uid]);

  const coinBalance = privateInfo?.coinBalance || 0;
  const diamondsBalance = creatorWallet?.diamondsBalance || 0;
  const earningsNgn = creatorWallet?.earningsNgn || 0;
  const minWithdrawalNgn = settings.minWithdrawalNgn || 5000;
  const diamondRate = settings.diamondToNgnRate || 15;

  async function handleStartCheckout(pack: CoinPackage, gateway: 'paystack' | 'flutterwave') {
    setBusy(true);
    setError('');
    setNotice('');
    setSelectedPack(pack);
    setVerifyGateway(gateway);
    const totalCoins = pack.coins + pack.bonusCoins;

    try {
      if (gateway === 'paystack') {
        const res = await apiRequest<{ authorizationUrl: string; reference: string }>(
          '/api/payments/paystack/initialize',
          {
            method: 'POST',
            body: {
              packageId: pack.id,
              coins: totalCoins,
              amountNgn: pack.priceNgn,
              email: privateInfo?.email || undefined,
              callbackUrl: window.location.href,
            },
          }
        );
        setVerifyRefInput(res.reference);
        setNotice(`Paystack checkout initialized (Ref: ${res.reference}). Complete payment in the checkout link and verify below.`);
        const a = document.createElement('a');
        a.href = res.authorizationUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
      } else {
        const res = await apiRequest<{ paymentLink: string; txRef: string }>(
          '/api/payments/flutterwave/initialize',
          {
            method: 'POST',
            body: {
              packageId: pack.id,
              coins: totalCoins,
              amountNgn: pack.priceNgn,
              email: privateInfo?.email || undefined,
              name: currentUser.displayName,
              redirectUrl: window.location.href,
            },
          }
        );
        setVerifyRefInput(res.txRef);
        setNotice(`Flutterwave checkout initialized (Ref: ${res.txRef}). Complete payment and verify below.`);
        const a = document.createElement('a');
        a.href = res.paymentLink;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize payment gateway.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyRefInput.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');

    try {
      const endpoint =
        verifyGateway === 'paystack'
          ? '/api/payments/paystack/verify'
          : '/api/payments/flutterwave/verify';
      const body =
        verifyGateway === 'paystack'
          ? {
              reference: verifyRefInput.trim(),
              expectedAmountNgn: selectedPack?.priceNgn,
              expectedCoins: selectedPack ? selectedPack.coins + selectedPack.bonusCoins : undefined,
            }
          : {
              txRef: verifyRefInput.trim(),
              expectedAmountNgn: selectedPack?.priceNgn,
              expectedCoins: selectedPack ? selectedPack.coins + selectedPack.bonusCoins : undefined,
            };

      const verified = await apiRequest<{
        verified: boolean;
        gateway: 'paystack' | 'flutterwave';
        reference: string;
        coinsCredited: number;
        amountNgn: number;
        receiptSig: string;
      }>(endpoint, { method: 'POST', body });

      // Credit coin wallet using server-verified receipt signature
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', currentUser.uid, 'private', 'info'), {
        coinBalance: coinBalance + verified.coinsCredited,
        lastReceiptSig: verified.receiptSig,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'wallet_transactions')), {
        userId: currentUser.uid,
        type: 'coin_purchase',
        amountCoins: verified.coinsCredited,
        amountNgn: verified.amountNgn,
        gateway: verified.gateway,
        gatewayRef: verified.reference,
        status: 'completed',
        description: `Purchased ${verified.coinsCredited.toLocaleString()} coins via ${verified.gateway}`,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: currentUser.uid,
        type: 'wallet',
        title: 'Coins Credited',
        body: `+${verified.coinsCredited.toLocaleString()} coins verified via ${verified.gateway}.`,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      setVerifyRefInput('');
      setNotice(`Payment verified server-side! +${verified.coinsCredited.toLocaleString()} coins added to your wallet.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server-side payment verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpgradeVipOrBoost(kind: 'vip' | 'boost') {
    const cost = kind === 'vip' ? settings.vipMonthlyCoins || 300 : settings.boostPriceCoins || 150;
    if (coinBalance < cost) {
      setError(`You need ${cost} coins to activate ${kind === 'vip' ? 'VIVID VIP' : 'Profile Boost'}.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', currentUser.uid, 'private', 'info'), {
        coinBalance: coinBalance - cost,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', currentUser.uid), {
        ...(kind === 'vip' ? { isVip: true } : { isPromoted: true }),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'wallet_transactions')), {
        userId: currentUser.uid,
        type: kind === 'vip' ? 'vip_subscription' : 'profile_boost',
        amountCoins: -cost,
        amountNgn: 0,
        gateway: 'internal',
        status: 'completed',
        description: kind === 'vip' ? 'Activated VIVID VIP Membership' : 'Activated Discovery Profile Boost',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setNotice(kind === 'vip' ? 'VIVID VIP activated!' : 'Profile Boost activated for Discovery!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete upgrade.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    const dCount = Number(withdrawDiamonds);
    const ngnVal = dCount * diamondRate;
    if (!Number.isFinite(dCount) || dCount <= 0 || dCount > diamondsBalance) {
      setError('Enter a valid diamond amount within your available balance.');
      return;
    }
    if (ngnVal < minWithdrawalNgn) {
      setError(`Minimum withdrawal threshold is ₦${minWithdrawalNgn.toLocaleString()}.`);
      return;
    }
    if (accountNumber.trim().length < 10) {
      setError('Enter a valid 10-digit Nigerian NUBAN bank account number.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'creator_wallets', currentUser.uid), {
        diamondsBalance: diamondsBalance - dCount,
        earningsNgn: Math.max(0, earningsNgn - ngnVal),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', currentUser.uid, 'private', 'info'), {
        bankName,
        bankAccountNumber: accountNumber.trim(),
        bankAccountName: accountName.trim(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'withdrawals')), {
        creatorId: currentUser.uid,
        creatorName: currentUser.displayName,
        amountDiamonds: dCount,
        amountNgn: ngnVal,
        bankName,
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
        status: 'pending',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: currentUser.uid,
        type: 'withdrawal',
        title: 'Withdrawal Submitted',
        body: `₦${ngnVal.toLocaleString()} payout request to ${bankName} is pending admin review.`,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setWithdrawDiamonds('');
      setNotice(`Withdrawal request for ₦${ngnVal.toLocaleString()} submitted for administrative approval.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit withdrawal.');
    } finally {
      setBusy(false);
    }
  }

  async function handleClaimReferral(refItem: ReferralRecord) {
    if (refItem.status !== 'qualified') return;
    setBusy(true);
    setError('');
    try {
      const { receiptSig } = await apiRequest<{ receiptSig: string }>('/api/wallet/sign-referral', {
        method: 'POST',
        body: { referralId: refItem.id, rewardCoins: refItem.rewardCoins },
      });
      await updateDoc(doc(db, 'users', currentUser.uid, 'private', 'info'), {
        coinBalance: coinBalance + refItem.rewardCoins,
        referralEarningsCoins: (privateInfo?.referralEarningsCoins || 0) + refItem.rewardCoins,
        referralCount: (privateInfo?.referralCount || 0) + 1,
        lastReceiptSig: receiptSig,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'wallet_transactions'), {
        userId: currentUser.uid,
        type: 'referral_bonus',
        amountCoins: refItem.rewardCoins,
        amountNgn: 0,
        gateway: 'internal',
        gatewayRef: refItem.id,
        status: 'completed',
        description: `Referral bonus for ${refItem.referredName}`,
        createdAt: serverTimestamp(),
      });
      setNotice(`Claimed +${refItem.rewardCoins} referral bonus coins!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to claim referral reward.');
    } finally {
      setBusy(false);
    }
  }

  const inviteUrl = `${window.location.origin}/?ref=${currentUser.referralCode}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Wallet, Gift Shop &amp; Referrals</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage coins, Paystack &amp; Flutterwave top-ups, creator payouts, and referral rewards.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          {(
            [
              ['coin', 'Coin Wallet'],
              ['creator', 'Creator Earnings'],
              ['giftshop', 'Gift Shop'],
              ['referrals', 'Referrals'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                section === id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Dual Wallet Summary Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">User Coin Wallet</span>
            <Coins className="h-5 w-5 text-amber-500" />
          </div>
          <p className="mt-2 font-mono-num text-3xl font-bold">{coinBalance.toLocaleString()} coins</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Used for virtual gifts, premium calls, VIP status &amp; profile boosts.
          </p>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Creator Earnings Wallet</span>
            <Gem className="h-5 w-5 text-sky-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <p className="font-mono-num text-3xl font-bold">₦{earningsNgn.toLocaleString()}</p>
            <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
              ({diamondsBalance.toLocaleString()} Diamonds · ₦{diamondRate}/Diamond)
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Min withdrawal: ₦{minWithdrawalNgn.toLocaleString()} · Platform commission: {settings.platformCommissionPct}%
          </p>
        </div>
      </div>

      {section === 'coin' && (
        <div className="space-y-6">
          {/* Coin Packages */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold">Buy VIVID Coins</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nigerian Naira checkout via Paystack &amp; Flutterwave (Cards, Bank Transfer, USSD, OPay)
                </p>
              </div>
              {gatewayStatus && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Paystack: {gatewayStatus.paystackConfigured ? 'Ready' : 'Needs Key'} · Flutterwave: {gatewayStatus.flutterwaveConfigured ? 'Ready' : 'Needs Key'}
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {coinPackages.filter((p) => p.isActive).map((pack) => (
                <div
                  key={pack.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 ${
                    pack.isPopular
                      ? 'border-rose-500 bg-rose-50/40 dark:bg-rose-950/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      {pack.isPopular ? 'Most Popular' : pack.title}
                    </p>
                    <p className="mt-1 font-mono-num text-2xl font-bold">
                      {pack.coins.toLocaleString()}
                      {pack.bonusCoins > 0 && (
                        <span className="ml-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          +{pack.bonusCoins}
                        </span>
                      )}
                    </p>
                    <p className="mt-1 font-mono-num text-sm font-semibold text-slate-700 dark:text-slate-300">
                      ₦{pack.priceNgn.toLocaleString()} · ${pack.priceUsd}
                    </p>
                  </div>

                  <div className="mt-4 space-y-2">
                    <button
                      disabled={busy}
                      onClick={() => handleStartCheckout(pack, 'paystack')}
                      className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      <span>Pay with Paystack</span>
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => handleStartCheckout(pack, 'flutterwave')}
                      className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                      <span>Pay with Flutterwave</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Server-Side Payment Verification Form */}
            <form
              onSubmit={handleVerifyPayment}
              className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-end dark:border-slate-800"
            >
              <div className="flex-1">
                <label className="block text-xs font-semibold">Verify Completed Gateway Reference (Server-Side)</label>
                <input
                  type="text"
                  value={verifyRefInput}
                  onChange={(e) => setVerifyRefInput(e.target.value)}
                  placeholder="Paste Paystack reference or Flutterwave tx_ref"
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-xs outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                />
              </div>
              <select
                value={verifyGateway}
                onChange={(e) => setVerifyGateway(e.target.value as 'paystack' | 'flutterwave')}
                className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
              >
                <option value="paystack">Paystack</option>
                <option value="flutterwave">Flutterwave</option>
              </select>
              <button
                type="submit"
                disabled={busy || !verifyRefInput.trim()}
                className="flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Verify &amp; Credit Coins</span>
              </button>
            </form>
          </div>

          {/* Premium Subscriptions & Boosts */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="flex items-center gap-2">
                  <Crown className="h-5 w-5 text-amber-500" />
                  <h3 className="font-display text-base font-bold">VIVID VIP Membership</h3>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  VIP crown badge, priority room placement &amp; enhanced discovery filters.
                </p>
              </div>
              <button
                disabled={busy || currentUser.isVip}
                onClick={() => handleUpgradeVipOrBoost('vip')}
                className="min-h-[40px] shrink-0 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {currentUser.isVip ? 'Active VIP' : `${settings.vipMonthlyCoins || 300} Coins`}
              </button>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-rose-500" />
                  <h3 className="font-display text-base font-bold">Discovery Spotlight Boost</h3>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Feature your profile at the top of Recommended &amp; International feeds.
                </p>
              </div>
              <button
                disabled={busy || currentUser.isPromoted}
                onClick={() => handleUpgradeVipOrBoost('boost')}
                className="min-h-[40px] shrink-0 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {currentUser.isPromoted ? 'Promoted' : `${settings.boostPriceCoins || 150} Coins`}
              </button>
            </div>
          </div>

          {/* Transaction Ledger */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold">Transaction History</h3>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No wallet transactions yet.</p>
              ) : (
                transactions.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between py-3 text-xs">
                    <div>
                      <p className="font-semibold">{tx.description}</p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {tx.gateway} · {tx.status}
                      </p>
                    </div>
                    <div className="text-right font-mono-num">
                      <p className={tx.amountCoins >= 0 ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-bold text-slate-900 dark:text-white'}>
                        {tx.amountCoins >= 0 ? `+${tx.amountCoins}` : tx.amountCoins} coins
                      </p>
                      {tx.amountNgn > 0 && <p className="text-slate-500">₦{tx.amountNgn.toLocaleString()}</p>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {section === 'creator' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleRequestWithdrawal}
            className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="font-display text-lg font-bold">Request Creator Payout</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Available: {diamondsBalance.toLocaleString()} Diamonds (₦{earningsNgn.toLocaleString()}) · Min ₦{minWithdrawalNgn.toLocaleString()}
            </p>
            <div>
              <label className="block text-xs font-medium">Diamonds to Withdraw</label>
              <input
                type="number"
                min={1}
                max={Math.max(1, diamondsBalance)}
                required
                value={withdrawDiamonds}
                onChange={(e) => setWithdrawDiamonds(e.target.value)}
                placeholder="e.g. 500"
                className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-sm dark:border-slate-800 dark:bg-slate-950"
              />
              {Number(withdrawDiamonds) > 0 && (
                <p className="mt-1 font-mono-num text-xs text-emerald-600 dark:text-emerald-400">
                  Estimated Payout: ₦{(Number(withdrawDiamonds) * diamondRate).toLocaleString()}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium">Nigerian Bank</label>
              <select
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
              >
                {NIGERIAN_BANKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Account Number (NUBAN)</label>
              <input
                type="text"
                required
                minLength={10}
                maxLength={10}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                placeholder="0123456789"
                className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Account Holder Name</label>
              <input
                type="text"
                required
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={busy || diamondsBalance <= 0}
              className="min-h-[46px] w-full rounded-xl bg-rose-600 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              Submit Withdrawal Request
            </button>
          </form>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-bold">Withdrawal History</h2>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {withdrawals.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">No withdrawal requests submitted yet.</p>
              ) : (
                withdrawals.map((w) => (
                  <div key={w.id} className="flex items-center justify-between py-3 text-xs">
                    <div>
                      <p className="font-semibold">
                        {w.bankName} · {w.accountNumber}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {w.amountDiamonds.toLocaleString()} Diamonds · {w.adminNote || 'Awaiting review'}
                      </p>
                    </div>
                    <div className="text-right font-mono-num">
                      <p className="font-bold">₦{w.amountNgn.toLocaleString()}</p>
                      <p className="capitalize text-amber-600 dark:text-amber-400">{w.status}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {section === 'giftshop' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold">Virtual Gift Shop</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Send roses, diamonds, luxury cars &amp; animated gifts inside any live broadcast, audio room, or profile.
              </p>
            </div>
            <Gift className="h-5 w-5 text-rose-500" />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {giftsCatalog.filter((g) => g.isActive).map((g) => (
              <div
                key={g.id}
                className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-800 dark:bg-slate-950"
              >
                <GiftSvg iconKey={g.iconKey} className="h-14 w-14" />
                <p className="mt-2 text-sm font-bold">{g.name}</p>
                <p className="text-[11px] capitalize text-slate-500 dark:text-slate-400">
                  {g.category} · {g.animationType}
                </p>
                <p className="mt-2 font-mono-num text-sm font-bold text-amber-600 dark:text-amber-400">
                  {g.coinValue.toLocaleString()} coins
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'referrals' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-bold">Invite Friends, Earn Coins</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Earn {settings.referralBonusCoins} bonus coins for every friend who registers using your unique code.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
                <div>
                  <p className="text-[11px] text-slate-500">Your Referral Code</p>
                  <p className="font-mono-num text-lg font-bold tracking-wider">{currentUser.referralCode}</p>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(inviteUrl);
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 2000);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  {copiedCode ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedCode ? 'Copied Link' : 'Copy Invite Link'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Tracked Registrations</h3>
              <Users className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {referrals.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No friends registered yet. Share your link above to start earning!
                </p>
              ) : (
                referrals.map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-3 text-xs">
                    <div>
                      <p className="font-semibold">{r.referredName}</p>
                      <p className="text-slate-500">Code: {r.codeUsed}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-num font-bold text-amber-600">+{r.rewardCoins} coins</span>
                      {r.status === 'qualified' && (
                        <button
                          disabled={busy}
                          onClick={() => handleClaimReferral(r)}
                          className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Claim
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
