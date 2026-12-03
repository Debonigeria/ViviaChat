import React, { useState } from 'react';
import {
  doc,
  updateDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import {
  BadgeCheck,
  Crown,
  Wallet,
  Users,
  Bell,
  Phone,
  Shield,
  Sun,
  Moon,
  LogOut,
  Camera,
  Check,
  AlertCircle,
  Ban,
  History,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { apiRequest, uploadMediaFile } from '../lib/api';
import { toggleBlockUser } from '../lib/socialActions';
import type {
  NotificationItem,
  PrivateUserInfo,
  PublicProfile,
} from '../types';

interface ProfileAndNotificationsProps {
  mode: 'profile' | 'notifications';
  currentUser: PublicProfile;
  privateInfo: PrivateUserInfo | null;
  notifications: NotificationItem[];
  blockedProfiles: PublicProfile[];
  isAdmin: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenWallet: () => void;
  onOpenReferrals: () => void;
  onOpenAdmin: () => void;
  onOpenCallHistory: () => void;
  onUnblocked: (uid: string) => void;
}

export function ProfileAndNotifications({
  mode,
  currentUser,
  privateInfo,
  notifications,
  blockedProfiles,
  isAdmin,
  isDark,
  onToggleTheme,
  onOpenWallet,
  onOpenReferrals,
  onOpenAdmin,
  onOpenCallHistory,
  onUnblocked,
}: ProfileAndNotificationsProps) {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [bio, setBio] = useState(currentUser.bio || '');
  const [city, setCity] = useState(currentUser.city || '');
  const [country, setCountry] = useState(currentUser.country);
  const [callRate, setCallRate] = useState(String(currentUser.callRatePerMin || 0));
  const [phoneInput, setPhoneInput] = useState(privateInfo?.phone || '+234');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const rate = Math.min(500, Math.max(0, Number(callRate) || 0));
      await updateDoc(doc(db, 'users', currentUser.uid), {
        displayName: displayName.trim() || currentUser.displayName,
        bio: bio.trim(),
        city: city.trim(),
        country: country.trim() || currentUser.country,
        callRatePerMin: rate,
        updatedAt: serverTimestamp(),
      });
      setEditing(false);
      setFeedback('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePhotoUpload(file: File, field: 'avatarUrl' | 'coverUrl') {
    setBusy(true);
    setError('');
    try {
      const url = await uploadMediaFile(file);
      await updateDoc(doc(db, 'users', currentUser.uid), {
        [field]: url,
        updatedAt: serverTimestamp(),
      });
      setFeedback(field === 'avatarUrl' ? 'Profile photo updated.' : 'Cover photo updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendPhoneOtp() {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await apiRequest('/api/auth/otp/send', {
        method: 'POST',
        body: { target: phoneInput.trim(), channel: 'phone' },
      });
      setOtpSent(true);
      setFeedback('OTP code sent to your phone.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest('/api/auth/otp/verify', {
        method: 'POST',
        body: { target: phoneInput.trim(), code: otpInput.trim() },
      });
      await updateDoc(doc(db, 'users', currentUser.uid, 'private', 'info'), {
        phone: phoneInput.trim(),
        phoneVerified: true,
        updatedAt: serverTimestamp(),
      });
      setOtpSent(false);
      setOtpInput('');
      setFeedback('Phone number verified!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function markAllNotificationsRead() {
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    unread.forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { isRead: true });
    });
    await batch.commit().catch(() => {});
  }

  if (mode === 'notifications') {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Notifications</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Followers, messages, calls, live streams, gifts, referrals &amp; payouts
            </p>
          </div>
          {notifications.some((n) => !n.isRead) && (
            <button
              onClick={markAllNotificationsRead}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
            >
              Mark all read
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 rounded-3xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {notifications.length === 0 ? (
            <div className="p-10 text-center">
              <Bell className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-semibold">All caught up</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Activity notifications appear here in real time.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  if (!n.isRead) {
                    updateDoc(doc(db, 'notifications', n.id), { isRead: true }).catch(() => {});
                  }
                }}
                className={`flex w-full items-start justify-between gap-4 p-4 text-left transition-colors ${
                  !n.isRead ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                }`}
              >
                <div>
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 capitalize">
                    {n.type}
                  </p>
                  <p className="mt-0.5 text-sm font-bold">{n.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.body}</p>
                </div>
                {!n.isRead && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-rose-600" />}
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isAdmin && (
        <button
          onClick={onOpenAdmin}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3.5 text-left hover:border-rose-500 dark:border-rose-900 dark:bg-rose-950/40"
        >
          <div className="flex items-center gap-3">
            <Shield className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">Enter Super Admin Console</p>
              <p className="text-xs text-rose-700 dark:text-rose-300">Manage users, rooms, payouts, gifts &amp; platform rates</p>
            </div>
          </div>
          <span className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white">Open</span>
        </button>
      )}

      {/* Cover + Avatar Card */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="relative h-44 w-full bg-slate-800">
          <img
            src={currentUser.coverUrl || '/src/assets/images/vivid_live_stage_1796291850401.jpg'}
            alt="Profile cover"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <label className="absolute right-4 top-4 flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl bg-black/60 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-black/80">
            <Camera className="h-3.5 w-3.5" />
            <span>Change Cover</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handlePhotoUpload(e.target.files[0], 'coverUrl')}
            />
          </label>
        </div>

        <div className="px-6 pb-6">
          <div className="relative -mt-12 flex flex-wrap items-end justify-between gap-4">
            <div className="relative h-24 w-24 overflow-hidden rounded-2xl border-4 border-white bg-slate-200 shadow-md dark:border-slate-900">
              <img
                src={currentUser.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                alt={currentUser.displayName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <label className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/35 opacity-0 hover:opacity-100 transition-opacity">
                <Camera className="h-5 w-5 text-white" />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handlePhotoUpload(e.target.files[0], 'avatarUrl')}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setEditing((v) => !v)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {editing ? 'Cancel Edit' : 'Edit Profile'}
              </button>
              <button
                onClick={onToggleTheme}
                aria-label="Toggle Light or Dark Theme"
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
                <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
              </button>
              <button
                onClick={() => signOut(auth)}
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-800"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-2xl font-bold">{currentUser.displayName}</h1>
              {currentUser.isVerified && <BadgeCheck className="h-5 w-5 text-sky-500" />}
              {currentUser.isVip && <Crown className="h-5 w-5 text-amber-500" />}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              @{currentUser.username} · {currentUser.age} yrs · {currentUser.city ? `${currentUser.city}, ` : ''}{currentUser.country} · Call Rate: {currentUser.callRatePerMin || 0} coins/min
            </p>
            {currentUser.bio && <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">{currentUser.bio}</p>}
          </div>

          <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200 py-3 text-center dark:divide-slate-800 dark:border-slate-800">
            <div>
              <p className="font-mono-num text-lg font-bold">{currentUser.followersCount.toLocaleString()}</p>
              <p className="text-xs text-slate-500">Followers</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-bold">{currentUser.followingCount.toLocaleString()}</p>
              <p className="text-xs text-slate-500">Following</p>
            </div>
            <div>
              <p className="font-mono-num text-lg font-bold">{(privateInfo?.coinBalance || 0).toLocaleString()}</p>
              <p className="text-xs text-slate-500">Coins</p>
            </div>
          </div>

          {error && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {feedback && (
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              <Check className="h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {editing && (
            <form onSubmit={handleSaveProfile} className="mt-5 space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Display Name</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Premium Call Rate (coins/min)</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={callRate}
                    onChange={(e) => setCallRate(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-sm dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Country</label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Bio</label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] rounded-xl bg-rose-600 px-5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Save Changes
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Quick Action Hub */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          onClick={onOpenWallet}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-rose-400 dark:border-slate-800 dark:bg-slate-900"
        >
          <Wallet className="h-5 w-5 text-amber-500" />
          <div>
            <p className="text-sm font-bold">Wallet &amp; Payouts</p>
            <p className="text-xs text-slate-500">Paystack &amp; Flutterwave</p>
          </div>
        </button>
        <button
          onClick={onOpenReferrals}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-rose-400 dark:border-slate-800 dark:bg-slate-900"
        >
          <Users className="h-5 w-5 text-emerald-500" />
          <div>
            <p className="text-sm font-bold">Referral Program</p>
            <p className="font-mono-num text-xs text-slate-500">{currentUser.referralCode}</p>
          </div>
        </button>
        <button
          onClick={onOpenCallHistory}
          className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-rose-400 dark:border-slate-800 dark:bg-slate-900"
        >
          <History className="h-5 w-5 text-sky-500" />
          <div>
            <p className="text-sm font-bold">Call History</p>
            <p className="text-xs text-slate-500">Voice &amp; Video Logs</p>
          </div>
        </button>
        {isAdmin && (
          <button
            onClick={onOpenAdmin}
            className="flex items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50/50 p-4 text-left hover:border-rose-500 dark:border-rose-900 dark:bg-rose-950/30"
          >
            <Shield className="h-5 w-5 text-rose-600" />
            <div>
              <p className="text-sm font-bold">Admin Console</p>
              <p className="text-xs text-rose-600 dark:text-rose-400">RBAC Controls</p>
            </div>
          </button>
        )}
      </div>

      {/* Phone OTP Verification & Blocked Users */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Phone OTP Verification</h2>
            <Phone className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Status: {privateInfo?.phoneVerified ? `Verified (${privateInfo.phone})` : 'Not verified yet'}
          </p>
          <div className="mt-4 flex gap-2">
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+2348012345678"
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-xs dark:border-slate-800 dark:bg-slate-950"
            />
            <button
              disabled={busy}
              onClick={handleSendPhoneOtp}
              className="min-h-[40px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white dark:bg-rose-600"
            >
              Send OTP
            </button>
          </div>
          {otpSent && (
            <form onSubmit={handleVerifyPhoneOtp} className="mt-3 flex gap-2">
              <input
                type="text"
                required
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value)}
                placeholder="6-digit OTP"
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-xs dark:border-slate-800 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white"
              >
                Verify
              </button>
            </form>
          )}
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Blocked Users</h2>
            <Ban className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {blockedProfiles.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">You have not blocked anyone.</p>
            ) : (
              blockedProfiles.map((b) => (
                <div key={b.uid} className="flex items-center justify-between py-2.5 text-xs">
                  <span className="font-semibold">{b.displayName}</span>
                  <button
                    onClick={async () => {
                      await toggleBlockUser(currentUser.uid, b.uid, true);
                      onUnblocked(b.uid);
                    }}
                    className="font-semibold text-rose-600 hover:underline"
                  >
                    Unblock
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
