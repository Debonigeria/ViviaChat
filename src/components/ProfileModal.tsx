import React, { useState } from 'react';
import {
  X,
  BadgeCheck,
  MessageCircle,
  Video,
  Phone,
  Gift,
  UserPlus,
  UserCheck,
  Ban,
  Flag,
  Crown,
  MapPin,
} from 'lucide-react';
import type { GiftItem, PlatformSettings, PublicProfile } from '../types';
import { GiftSvg } from './GiftArtwork';
import {
  toggleFollowUser,
  toggleBlockUser,
  submitSafetyReport,
  sendVirtualGift,
} from '../lib/socialActions';

interface ProfileModalProps {
  profile: PublicProfile;
  currentUser: PublicProfile;
  coinBalance: number;
  isFollowing: boolean;
  isBlocked: boolean;
  isOnline: boolean;
  giftsCatalog: GiftItem[];
  settings: PlatformSettings;
  onClose: () => void;
  onMessage: (target: PublicProfile) => void;
  onStartCall: (target: PublicProfile, type: 'video' | 'voice') => void;
  onGiftSuccess: (giftName: string, iconKey: string, coinValue: number, newBalance: number) => void;
  onFollowChanged: (targetUid: string, nowFollowing: boolean) => void;
  onBlockChanged: (targetUid: string, nowBlocked: boolean) => void;
  onOpenWallet: () => void;
}

export function ProfileModal({
  profile,
  currentUser,
  coinBalance,
  isFollowing,
  isBlocked,
  isOnline,
  giftsCatalog,
  settings,
  onClose,
  onMessage,
  onStartCall,
  onGiftSuccess,
  onFollowChanged,
  onBlockChanged,
  onOpenWallet,
}: ProfileModalProps) {
  const [showGifts, setShowGifts] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or inappropriate behavior');
  const [reportDetails, setReportDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const isSelf = profile.uid === currentUser.uid;
  const activeGifts = giftsCatalog.filter((g) => g.isActive);

  async function handleFollow() {
    setBusy(true);
    setFeedback('');
    try {
      const next = await toggleFollowUser(currentUser, profile, isFollowing);
      onFollowChanged(profile.uid, next);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update follow status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBlock() {
    setBusy(true);
    setFeedback('');
    try {
      const next = await toggleBlockUser(currentUser.uid, profile.uid, isBlocked);
      onBlockChanged(profile.uid, next);
      setFeedback(next ? 'User blocked. They can no longer contact you.' : 'User unblocked.');
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReport(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await submitSafetyReport({
        reporterId: currentUser.uid,
        targetUserId: profile.uid,
        targetType: 'user',
        targetId: profile.uid,
        reason: reportReason,
        details: reportDetails.trim(),
      });
      setShowReport(false);
      setReportDetails('');
      setFeedback('Report submitted to VIVID moderation team.');
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendGift(gift: GiftItem) {
    setBusy(true);
    setFeedback('');
    try {
      const res = await sendVirtualGift({
        sender: currentUser,
        senderCoinBalance: coinBalance,
        recipientId: profile.uid,
        recipientName: profile.displayName,
        gift,
        settings,
        contextType: 'profile',
        contextId: profile.uid,
      });
      onGiftSuccess(gift.name, gift.iconKey, gift.coinValue, res.newCoinBalance);
      setShowGifts(false);
      setFeedback(`Sent ${gift.name} to ${profile.displayName}!`);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Gift failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900">
        {/* Cover */}
        <div className="relative h-40 w-full bg-slate-800">
          <img
            src={profile.coverUrl || '/src/assets/images/vivid_live_stage_1796291850401.jpg'}
            alt={`${profile.displayName} cover`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
          <button
            onClick={onClose}
            aria-label="Close profile"
            className="absolute right-3 top-3 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm hover:bg-black/75"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Identity */}
        <div className="px-6 pb-6">
          <div className="relative -mt-12 flex items-end justify-between gap-4">
            <div className="h-24 w-24 overflow-hidden rounded-2xl border-4 border-white bg-slate-200 shadow-md dark:border-slate-900">
              <img
                src={profile.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>

            {!isSelf && (
              <div className="flex items-center gap-2">
                <button
                  disabled={busy}
                  onClick={handleFollow}
                  className={`flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
                    isFollowing
                      ? 'border border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      : 'bg-rose-600 text-white hover:bg-rose-700'
                  }`}
                >
                  {isFollowing ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                  <span>{isFollowing ? 'Following' : 'Follow'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="mt-3">
            <div className="flex items-center gap-1.5">
              <h3 className="font-display text-xl font-bold">{profile.displayName}</h3>
              {profile.isVerified && <BadgeCheck className="h-5 w-5 text-sky-500" />}
              {profile.isVip && <Crown className="h-4 w-4 text-amber-500" />}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>@{profile.username}</span>
              <span aria-hidden="true">·</span>
              <span>{profile.age} yrs</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {profile.city ? `${profile.city}, ` : ''}{profile.country}
              </span>
              <span aria-hidden="true">·</span>
              <span className={isOnline || profile.onlineStatus === 'online' ? 'font-medium text-emerald-600 dark:text-emerald-400' : ''}>
                {isOnline || profile.onlineStatus === 'online' ? 'Online now' : profile.onlineStatus}
              </span>
            </div>
          </div>

          {profile.bio && (
            <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{profile.bio}</p>
          )}

          {/* Clean unboxed stats */}
          <div className="mt-4 grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-200 py-3 text-center dark:divide-slate-800 dark:border-slate-800">
            <div>
              <p className="font-mono-num text-base font-bold">{profile.followersCount.toLocaleString()}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">Followers</p>
            </div>
            <div>
              <p className="font-mono-num text-base font-bold">{profile.followingCount.toLocaleString()}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">Following</p>
            </div>
            <div>
              <p className="font-mono-num text-base font-bold">{profile.giftsReceivedCount.toLocaleString()}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">Gifts</p>
            </div>
          </div>

          {/* Interests as clean separated text */}
          {profile.interests && profile.interests.length > 0 && (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Interests: {profile.interests.join(' · ')}
            </p>
          )}

          {feedback && (
            <div className="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              {feedback}
            </div>
          )}

          {/* Primary Interaction Bar */}
          {!isSelf && !isBlocked && (
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <button
                onClick={() => onMessage(profile)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition-colors"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Chat</span>
              </button>
              <button
                onClick={() => onStartCall(profile, 'video')}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
              >
                <Video className="h-4 w-4" />
                <span>Video{profile.callRatePerMin ? ` · ${profile.callRatePerMin}/m` : ''}</span>
              </button>
              <button
                onClick={() => onStartCall(profile, 'voice')}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 transition-colors"
              >
                <Phone className="h-4 w-4" />
                <span>Voice</span>
              </button>
              <button
                onClick={() => setShowGifts((v) => !v)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300 transition-colors"
              >
                <Gift className="h-4 w-4" />
                <span>Send Gift</span>
              </button>
            </div>
          )}

          {/* Virtual Gift Tray */}
          {showGifts && !isSelf && (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold">Select a gift · Balance: {coinBalance.toLocaleString()} coins</span>
                <button onClick={onOpenWallet} className="text-xs font-semibold text-rose-600 hover:underline">
                  Buy Coins
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {activeGifts.map((g) => (
                  <button
                    key={g.id}
                    disabled={busy}
                    onClick={() => handleSendGift(g)}
                    className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-2 text-center hover:border-rose-400 dark:border-slate-800 dark:bg-slate-900 transition-colors"
                  >
                    <GiftSvg iconKey={g.iconKey} className="h-8 w-8" />
                    <span className="mt-1 w-full truncate text-[11px] font-medium">{g.name}</span>
                    <span className="font-mono-num text-[10px] text-amber-600 dark:text-amber-400">{g.coinValue}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Safety Controls */}
          {!isSelf && (
            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
              <button
                disabled={busy}
                onClick={handleBlock}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                <Ban className="h-3.5 w-3.5" />
                <span>{isBlocked ? 'Unblock User' : 'Block User'}</span>
              </button>
              <button
                onClick={() => setShowReport((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-rose-600 hover:text-rose-700 dark:text-rose-400"
              >
                <Flag className="h-3.5 w-3.5" />
                <span>Report User</span>
              </button>
            </div>
          )}

          {showReport && !isSelf && (
            <form onSubmit={handleReport} className="mt-3 space-y-2.5 rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/30">
              <label className="block text-xs font-semibold">Reason for report</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <option>Harassment or inappropriate behavior</option>
                <option>Scam or payment fraud</option>
                <option>Underage or safety concern</option>
                <option>Spam or impersonation</option>
              </select>
              <textarea
                rows={2}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Additional details for our moderation team..."
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[38px] rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Submit Report
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
