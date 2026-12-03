import React, { useState, useEffect } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  updateDoc,
  setDoc,
  addDoc,
  query,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Shield,
  Users,
  Radio,
  Gift,
  Coins,
  Banknote,
  Flag,
  Settings,
  BadgeCheck,
  UserX,
  UserCheck,
  Check,
  Database,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { seedCommunityIfAdmin } from '../data/seedCatalog';
import type {
  AdminRoleRecord,
  AdminRoleType,
  AudioRoom,
  CoinPackage,
  GiftCategory,
  GiftItem,
  LiveStream,
  PlatformSettings,
  PublicProfile,
  ReferralRecord,
  ReportItem,
  WalletTransaction,
  WithdrawalRequest,
} from '../types';

type AdminTab =
  | 'overview'
  | 'users'
  | 'rooms'
  | 'gifts'
  | 'finance'
  | 'reports'
  | 'settings';

interface AdminDashboardProps {
  currentUser: PublicProfile;
  users: PublicProfile[];
  liveStreams: LiveStream[];
  audioRooms: AudioRoom[];
  giftsCatalog: GiftItem[];
  coinPackages: CoinPackage[];
  settings: PlatformSettings;
}

export function AdminDashboard({
  currentUser,
  users,
  liveStreams,
  audioRooms,
  giftsCatalog,
  coinPackages,
  settings,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [userSearch, setUserSearch] = useState('');
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [admins, setAdmins] = useState<AdminRoleRecord[]>([]);

  // Settings form state
  const [commissionPct, setCommissionPct] = useState(String(settings.platformCommissionPct));
  const [diamondRate, setDiamondRate] = useState(String(settings.diamondToNgnRate));
  const [minWithdraw, setMinWithdraw] = useState(String(settings.minWithdrawalNgn));
  const [refBonus, setRefBonus] = useState(String(settings.referralBonusCoins));
  const [refCommPct, setRefCommPct] = useState(String(settings.referralCommissionPct));
  const [vipNgn, setVipNgn] = useState(String(settings.vipMonthlyPriceNgn));
  const [vipCoins, setVipCoins] = useState(String(settings.vipMonthlyCoins || 300));
  const [boostCoins, setBoostCoins] = useState(String(settings.boostPriceCoins || 150));

  // New gift form
  const [giftName, setGiftName] = useState('');
  const [giftCat, setGiftCat] = useState<GiftCategory>('luxury');
  const [giftCoins, setGiftCoins] = useState('150');
  const [giftIcon, setGiftIcon] = useState('diamond');

  // Admin role assignment
  const [roleUid, setRoleUid] = useState('');
  const [roleEmail, setRoleEmail] = useState('');
  const [roleType, setRoleType] = useState<AdminRoleType>('moderator');

  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const uW = onSnapshot(
      query(collection(db, 'withdrawals'), orderBy('createdAt', 'desc')),
      (s) => setWithdrawals(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalRequest, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'withdrawals')
    );
    const uTx = onSnapshot(
      query(collection(db, 'wallet_transactions'), orderBy('createdAt', 'desc')),
      (s) => setTransactions(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WalletTransaction, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'wallet_transactions')
    );
    const uRep = onSnapshot(
      query(collection(db, 'reports'), orderBy('createdAt', 'desc')),
      (s) => setReports(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportItem, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'reports')
    );
    const uRef = onSnapshot(
      collection(db, 'referrals'),
      (s) => setReferrals(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReferralRecord, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'referrals')
    );
    const uAdm = onSnapshot(
      collection(db, 'admins'),
      (s) => setAdmins(s.docs.map((d) => d.data() as AdminRoleRecord)),
      () => {}
    );

    return () => {
      uW();
      uTx();
      uRep();
      uRef();
      uAdm();
    };
  }, []);

  const totalCoinSalesNgn = transactions
    .filter((t) => t.type === 'coin_purchase' && t.status === 'completed')
    .reduce((acc, t) => acc + (t.amountNgn || 0), 0);
  const totalGiftCoinsVolume = transactions
    .filter((t) => t.type === 'gift_sent')
    .reduce((acc, t) => acc + Math.abs(t.amountCoins || 0), 0);
  const pendingWithdrawals = withdrawals.filter((w) => w.status === 'pending');
  const openReports = reports.filter((r) => r.status === 'open' || r.status === 'investigating');

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await setDoc(doc(db, 'platform_settings', 'config'), {
        platformCommissionPct: Number(commissionPct),
        diamondToNgnRate: Number(diamondRate),
        minWithdrawalNgn: Number(minWithdraw),
        referralBonusCoins: Number(refBonus),
        referralCommissionPct: Number(refCommPct),
        vipMonthlyPriceNgn: Number(vipNgn),
        vipMonthlyCoins: Number(vipCoins),
        boostPriceCoins: Number(boostCoins),
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      setNotice('Platform monetization & commission settings updated.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdrawalDecision(w: WithdrawalRequest, nextStatus: 'approved' | 'rejected' | 'paid') {
    await updateDoc(doc(db, 'withdrawals', w.id), {
      status: nextStatus,
      adminNote: `Processed by ${currentUser.displayName}`,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'notifications'), {
      userId: w.creatorId,
      type: 'withdrawal',
      title: `Withdrawal ${nextStatus}`,
      body: `Your payout request of ₦${w.amountNgn.toLocaleString()} was marked ${nextStatus}.`,
      isRead: false,
      createdAt: serverTimestamp(),
    });
    setNotice(`Withdrawal ${w.id} marked ${nextStatus}.`);
  }

  async function handleAddGift(e: React.FormEvent) {
    e.preventDefault();
    if (!giftName.trim()) return;
    const id = `gift_${Date.now()}`;
    await setDoc(doc(db, 'gifts_catalog', id), {
      id,
      name: giftName.trim(),
      category: giftCat,
      coinValue: Math.max(1, Number(giftCoins) || 50),
      animationType: 'burst',
      iconKey: giftIcon,
      isActive: true,
      sortOrder: giftsCatalog.length + 1,
      updatedAt: serverTimestamp(),
    });
    setGiftName('');
    setNotice('Added new virtual gift to catalog.');
  }

  async function handleSeedStarter() {
    setBusy(true);
    await seedCommunityIfAdmin();
    setBusy(false);
    setNotice('Starter creators, gifts, coin packages & live rooms synced to Firestore.');
  }

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return `${u.displayName} ${u.username} ${u.country}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/vivia_cutout_78541c3d.png"
            alt="Logo"
            className="h-12 w-auto object-contain shrink-0"
          />
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <Shield className="h-4 w-4" />
              <span>Super Admin · RBAC Administration Console</span>
            </div>
            <h1 className="mt-0.5 font-display text-2xl font-bold tracking-tight">Operations &amp; Governance</h1>
          </div>
        </div>
        <button
          disabled={busy}
          onClick={handleSeedStarter}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
        >
          <Database className="h-4 w-4 text-rose-500" />
          <span>Sync Starter Catalog &amp; Creators</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
        {(
          [
            ['overview', 'Analytics'],
            ['users', `Users (${users.length})`],
            ['rooms', 'Live Monitor'],
            ['gifts', 'Gifts & Packs'],
            ['finance', `Payouts (${pendingWithdrawals.length})`],
            ['reports', `Reports (${openReports.length})`],
            ['settings', 'Rates & RBAC'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Check className="h-4 w-4" />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Registered Members</p>
              <p className="mt-1 font-mono-num text-2xl font-bold">{users.length}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Coin Purchase Revenue</p>
              <p className="mt-1 font-mono-num text-2xl font-bold">₦{totalCoinSalesNgn.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Gift Coins Volume</p>
              <p className="mt-1 font-mono-num text-2xl font-bold">{totalGiftCoinsVolume.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500">Tracked Referrals</p>
              <p className="mt-1 font-mono-num text-2xl font-bold">{referrals.length}</p>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold">Recent Financial Transactions</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Description</th>
                    <th className="py-2 pr-4">Gateway</th>
                    <th className="py-2 text-right">Coins</th>
                    <th className="py-2 pl-4 text-right">NGN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transactions.slice(0, 15).map((tx) => (
                    <tr key={tx.id} className="h-10">
                      <td className="pr-4 font-semibold capitalize">{tx.type.replace('_', ' ')}</td>
                      <td className="pr-4 text-slate-600 dark:text-slate-400">{tx.description}</td>
                      <td className="pr-4 capitalize">{tx.gateway}</td>
                      <td className="text-right font-mono-num">{tx.amountCoins}</td>
                      <td className="pl-4 text-right font-mono-num">₦{tx.amountNgn.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-display text-base font-bold">User Directory &amp; Verification</h2>
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filter users..."
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
            />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredUsers.map((u) => (
              <div key={u.uid} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div className="flex items-center gap-3">
                  <img
                    src={u.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                    alt={u.displayName}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-xl object-cover"
                  />
                  <div>
                    <div className="flex items-center gap-1">
                      <span className="font-bold">{u.displayName}</span>
                      {u.isVerified && <BadgeCheck className="h-4 w-4 text-sky-500" />}
                    </div>
                    <p className="text-slate-500">@{u.username} · {u.country} · {u.isSuspended ? 'Suspended' : 'Active'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      updateDoc(doc(db, 'users', u.uid), {
                        isVerified: !u.isVerified,
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className="min-h-[34px] rounded-lg border border-slate-200 px-3 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    {u.isVerified ? 'Remove Badge' : 'Verify Badge'}
                  </button>
                  <button
                    onClick={() =>
                      updateDoc(doc(db, 'users', u.uid), {
                        isSuspended: !u.isSuspended,
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className={`min-h-[34px] rounded-lg px-3 font-semibold text-white ${
                      u.isSuspended ? 'bg-emerald-600' : 'bg-rose-600'
                    }`}
                  >
                    {u.isSuspended ? 'Reactivate' : 'Suspend'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'rooms' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold">Live Video Broadcasts</h2>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {liveStreams.filter((s) => s.status === 'live').map((s) => (
                <div key={s.id} className="flex items-center justify-between py-3 text-xs">
                  <div>
                    <p className="font-bold">{s.title}</p>
                    <p className="text-slate-500">{s.hostName} · {s.viewerCount} watching</p>
                  </div>
                  <button
                    onClick={() =>
                      updateDoc(doc(db, 'live_streams', s.id), {
                        status: 'ended',
                        endedAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white"
                  >
                    Force End
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold">Active Audio Rooms</h2>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {audioRooms.filter((r) => r.status === 'live').map((r) => (
                <div key={r.id} className="flex items-center justify-between py-3 text-xs">
                  <div>
                    <p className="font-bold">{r.title}</p>
                    <p className="text-slate-500">{r.hostName} · {r.speakerIds.length} speakers</p>
                  </div>
                  <button
                    onClick={() =>
                      updateDoc(doc(db, 'audio_rooms', r.id), {
                        status: 'ended',
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white"
                  >
                    Close Room
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'gifts' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleAddGift}
            className="space-y-3 rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="font-display text-base font-bold">Add Virtual Gift</h2>
            <input
              type="text"
              required
              value={giftName}
              onChange={(e) => setGiftName(e.target.value)}
              placeholder="Gift Name"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
            />
            <select
              value={giftCat}
              onChange={(e) => setGiftCat(e.target.value as GiftCategory)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
            >
              <option value="roses">Roses</option>
              <option value="hearts">Hearts</option>
              <option value="diamonds">Diamonds</option>
              <option value="cars">Cars</option>
              <option value="flowers">Flowers</option>
              <option value="luxury">Luxury</option>
              <option value="animated">Animated</option>
            </select>
            <select
              value={giftIcon}
              onChange={(e) => setGiftIcon(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
            >
              <option value="rose">Rose Icon</option>
              <option value="heart">Heart Icon</option>
              <option value="bouquet">Bouquet Icon</option>
              <option value="diamond">Diamond Icon</option>
              <option value="car">Sports Car Icon</option>
              <option value="crown">Crown Icon</option>
              <option value="yacht">Yacht Icon</option>
              <option value="fireworks">Fireworks Icon</option>
            </select>
            <input
              type="number"
              min={1}
              required
              value={giftCoins}
              onChange={(e) => setGiftCoins(e.target.value)}
              placeholder="Coin Value"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-xs dark:border-slate-800 dark:bg-slate-950"
            />
            <button type="submit" className="min-h-[42px] w-full rounded-xl bg-rose-600 text-xs font-semibold text-white">
              Add Gift
            </button>
          </form>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold">Gift Catalog &amp; Coin Packages</h2>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {giftsCatalog.map((g) => (
                <div key={g.id} className="flex items-center justify-between py-2.5 text-xs">
                  <div>
                    <span className="font-bold">{g.name}</span>
                    <span className="ml-2 text-slate-500">({g.category})</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num font-bold text-amber-600">{g.coinValue} coins</span>
                    <button
                      onClick={() =>
                        updateDoc(doc(db, 'gifts_catalog', g.id), {
                          isActive: !g.isActive,
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1 dark:border-slate-700"
                    >
                      {g.isActive ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <h3 className="mt-6 font-display text-sm font-bold">Coin Packages</h3>
            <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
              {coinPackages.map((p) => (
                <div key={p.id} className="flex items-center justify-between py-2.5 text-xs">
                  <span>{p.title} ({p.coins} + {p.bonusCoins} bonus)</span>
                  <div className="flex items-center gap-2 font-mono-num">
                    <span>₦{p.priceNgn.toLocaleString()}</span>
                    <button
                      onClick={() =>
                        updateDoc(doc(db, 'coin_packages', p.id), {
                          priceNgn: p.priceNgn + 500,
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="rounded-lg border border-slate-200 px-2 py-1 dark:border-slate-700"
                    >
                      +₦500
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'finance' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-base font-bold">Creator Withdrawal Requests</h2>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {withdrawals.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">No withdrawal requests yet.</p>
            ) : (
              withdrawals.map((w) => (
                <div key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <p className="font-bold">{w.creatorName} · ₦{w.amountNgn.toLocaleString()}</p>
                    <p className="text-slate-500">
                      {w.bankName} · {w.accountNumber} ({w.accountName}) · Status: <span className="font-semibold capitalize">{w.status}</span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleWithdrawalDecision(w, 'approved')}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => handleWithdrawalDecision(w, 'paid')}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white dark:bg-sky-600"
                    >
                      Mark Paid
                    </button>
                    <button
                      onClick={() => handleWithdrawalDecision(w, 'rejected')}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-base font-bold">Moderation &amp; Safety Reports</h2>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {reports.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">No user reports submitted.</p>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <p className="font-bold">{r.reason}</p>
                    <p className="text-slate-500">Target: {r.targetUserId} · Status: {r.status}</p>
                    {r.details && <p className="mt-1 text-slate-600 dark:text-slate-300">{r.details}</p>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() =>
                        updateDoc(doc(db, 'reports', r.id), {
                          status: 'resolved',
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                    >
                      Resolve
                    </button>
                    <button
                      onClick={() =>
                        updateDoc(doc(db, 'reports', r.id), {
                          status: 'dismissed',
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold dark:border-slate-700"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveSettings}
            className="space-y-3 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="font-display text-base font-bold">Monetization &amp; Commission Rules</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-medium">Platform Commission (%)</label>
                <input type="number" min={0} max={80} value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">Diamond-to-NGN Rate (₦)</label>
                <input type="number" min={1} value={diamondRate} onChange={(e) => setDiamondRate(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">Min Withdrawal (₦)</label>
                <input type="number" min={500} value={minWithdraw} onChange={(e) => setMinWithdraw(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">Referral Bonus (Coins)</label>
                <input type="number" min={0} value={refBonus} onChange={(e) => setRefBonus(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">Referral Commission (%)</label>
                <input type="number" min={0} max={50} value={refCommPct} onChange={(e) => setRefCommPct(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">VIP Price (Coins)</label>
                <input type="number" min={10} value={vipCoins} onChange={(e) => setVipCoins(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">VIP Monthly Price (₦)</label>
                <input type="number" min={100} value={vipNgn} onChange={(e) => setVipNgn(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
              <div>
                <label className="font-medium">Profile Boost (Coins)</label>
                <input type="number" min={10} value={boostCoins} onChange={(e) => setBoostCoins(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950" />
              </div>
            </div>
            <button type="submit" disabled={busy} className="min-h-[42px] rounded-xl bg-rose-600 px-5 text-xs font-semibold text-white">
              Save Platform Settings
            </button>
          </form>

          <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-bold">Role-Based Admin Permissions</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!roleUid.trim() || !roleEmail.trim()) return;
                await setDoc(doc(db, 'admins', roleUid.trim()), {
                  uid: roleUid.trim(),
                  email: roleEmail.trim(),
                  role: roleType,
                  createdAt: serverTimestamp(),
                });
                setRoleUid('');
                setRoleEmail('');
                setNotice('Assigned admin role.');
              }}
              className="space-y-2.5 text-xs"
            >
              <input
                type="text"
                required
                value={roleUid}
                onChange={(e) => setRoleUid(e.target.value)}
                placeholder="User UID"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num dark:border-slate-800 dark:bg-slate-950"
              />
              <input
                type="email"
                required
                value={roleEmail}
                onChange={(e) => setRoleEmail(e.target.value)}
                placeholder="Admin Email"
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-slate-800 dark:bg-slate-950"
              />
              <select
                value={roleType}
                onChange={(e) => setRoleType(e.target.value as AdminRoleType)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-slate-800 dark:bg-slate-950"
              >
                <option value="super_admin">Super Admin</option>
                <option value="finance_admin">Finance Admin</option>
                <option value="moderator">Moderator</option>
                <option value="support_agent">Support Agent</option>
              </select>
              <button type="submit" className="min-h-[40px] rounded-xl bg-slate-900 px-4 font-semibold text-white dark:bg-rose-600">
                Assign Role
              </button>
            </form>

            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {admins.map((a) => (
                <div key={a.uid} className="flex items-center justify-between py-2">
                  <span>{a.email}</span>
                  <span className="font-mono-num font-semibold capitalize">{a.role.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
