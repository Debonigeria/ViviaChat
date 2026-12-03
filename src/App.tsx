import React, { useState, useEffect, useMemo } from 'react';
import { onAuthStateChanged, signOut, sendEmailVerification, User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  addDoc,
  serverTimestamp,
  getDoc,
} from 'firebase/firestore';
import {
  Home,
  Compass,
  Radio,
  MessageCircle,
  User as UserIcon,
  Wallet,
  Bell,
  Users,
  Shield,
  Sun,
  Moon,
  Coins,
  Loader2,
  MapPin,
} from 'lucide-react';
import {
  getGeoPermissionState,
  requestBrowserGeolocation,
  saveUserCoarseLocation,
  startDeviceGpsWatch,
  stopDeviceGpsWatch,
} from './lib/location';
import { auth, db, BOOTSTRAPPED_ADMIN_EMAIL, handleFirestoreError, OperationType } from './lib/firebase';
import { realtime } from './lib/realtime';
import {
  DEFAULT_COIN_PACKAGES,
  DEFAULT_GIFT_CATALOG,
  DEFAULT_PLATFORM_SETTINGS,
  ensureCreatorWallet,
  seedCommunityIfAdmin,
} from './data/seedCatalog';
import { ensureConversationAndOpen, updateOnlinePresence } from './lib/socialActions';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { HomeAndDiscover } from './components/HomeAndDiscover';
import { LiveStage } from './components/LiveStage';
import { MessengerView } from './components/MessengerView';
import { ProfileAndNotifications } from './components/ProfileAndNotifications';
import { WalletAndReferrals } from './components/WalletAndReferrals';
import { AdminDashboard } from './components/AdminDashboard';
import { ProfileModal } from './components/ProfileModal';
import { LocationModal } from './components/LocationModal';
import { ActiveCallSession, CallHistoryModal, CallOverlay } from './components/CallOverlay';
import { ActiveGiftBurst, GiftCelebrationOverlay } from './components/GiftArtwork';
import type {
  AudioRoom,
  CallRecord,
  CoinPackage,
  CreatorWallet,
  GiftItem,
  LiveStream,
  NavTab,
  NotificationItem,
  PlatformSettings,
  PrivateUserInfo,
  PublicProfile,
  SubView,
} from './types';

function VividAppInner() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [currentUser, setCurrentUser] = useState<PublicProfile | null>(null);
  const [profileChecked, setProfileChecked] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState('');
  const [loadingSlow, setLoadingSlow] = useState(false);
  const [profileRetryNonce, setProfileRetryNonce] = useState(0);
  const [privateInfo, setPrivateInfo] = useState<PrivateUserInfo | null>(null);
  const [creatorWallet, setCreatorWallet] = useState<CreatorWallet | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [needsAdminVerification, setNeedsAdminVerification] = useState(false);
  const [adminVerifyNotice, setAdminVerifyNotice] = useState('');
  const [locationModalReason, setLocationModalReason] = useState<'discover' | 'golive' | 'nearby' | null>(null);
  const [headerGeoBusy, setHeaderGeoBusy] = useState(false);

  // Theme state synced with html.dark
  const [isDark, setIsDark] = useState(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('vivid_theme') : null;
    return saved ? saved === 'dark' : true;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    window.localStorage.setItem('vivid_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Navigation state
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [subView, setSubView] = useState<SubView>('main');

  // Shared Firestore state
  const [users, setUsers] = useState<PublicProfile[]>([]);
  const [liveStreams, setLiveStreams] = useState<LiveStream[]>([]);
  const [audioRooms, setAudioRooms] = useState<AudioRoom[]>([]);
  const [giftsCatalog, setGiftsCatalog] = useState<GiftItem[]>(
    DEFAULT_GIFT_CATALOG.map((g) => ({ ...g, updatedAt: new Date() }))
  );
  const [coinPackages, setCoinPackages] = useState<CoinPackage[]>(
    DEFAULT_COIN_PACKAGES.map((p) => ({ ...p, updatedAt: new Date() }))
  );
  const [settings, setSettings] = useState<PlatformSettings>({
    ...DEFAULT_PLATFORM_SETTINGS,
    updatedAt: new Date(),
  });
  const [followingUids, setFollowingUids] = useState<Set<string>>(new Set());
  const [blockedUids, setBlockedUids] = useState<Set<string>>(new Set());
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());

  // Interactive selections & overlays
  const [modalProfile, setModalProfile] = useState<PublicProfile | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [selectedStream, setSelectedStream] = useState<LiveStream | null>(null);
  const [selectedAudioRoom, setSelectedAudioRoom] = useState<AudioRoom | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [showCallHistory, setShowCallHistory] = useState(false);
  const [giftBurst, setGiftBurst] = useState<ActiveGiftBurst | null>(null);

  // 1. Auth Listener
  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setCurrentUser(null);
        setPrivateInfo(null);
        setCreatorWallet(null);
        setProfileChecked(false);
        setIsAdmin(false);
        setNeedsAdminVerification(false);
        stopDeviceGpsWatch();
        realtime.disconnect();
      }
    });
  }, []);

  // 2. Listen to Current User Profile & Admin Status
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    let active = true;
    setProfileChecked(false);
    setProfileLoadError('');
    setLoadingSlow(false);

    const slowTimer = window.setTimeout(() => {
      if (active) setLoadingSlow(true);
    }, 6000);

    const applyProfileSnapshot = (exists: boolean, data: PublicProfile | undefined) => {
      if (!active) return;
      if (exists && data) {
        setCurrentUser(data);
        realtime.connect(uid, data.displayName);
        updateOnlinePresence(uid, 'online');
        ensureCreatorWallet(uid).catch(() => {});
        if (data.coarseLat !== undefined && data.coarseLng !== undefined) {
          getGeoPermissionState().then((state) => {
            if (active && state === 'granted') {
              startDeviceGpsWatch((updated) => {
                saveUserCoarseLocation(uid, updated).catch(() => {});
              });
            }
          });
        }
      } else {
        setCurrentUser(null);
      }
      setProfileLoadError('');
      setProfileChecked(true);
    };

    const userDocRef = doc(db, 'users', uid);

    // Fast one-shot fetch + realtime subscription so loading never stalls silently
    getDoc(userDocRef)
      .then((snap) => {
        applyProfileSnapshot(snap.exists(), snap.exists() ? (snap.data() as PublicProfile) : undefined);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to reach database.';
        setProfileLoadError(msg);
        setProfileChecked(true);
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch {
          // Structured log emitted
        }
      });

    const unsubProfile = onSnapshot(
      userDocRef,
      (snap) => {
        applyProfileSnapshot(snap.exists(), snap.exists() ? (snap.data() as PublicProfile) : undefined);
      },
      (err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to sync profile.';
        setProfileLoadError(msg);
        setProfileChecked(true);
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch {
          // Structured log emitted
        }
      }
    );

    const unsubPrivate = onSnapshot(
      doc(db, 'users', uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) setPrivateInfo(snap.data() as PrivateUserInfo);
      },
      () => {}
    );

    const unsubCreator = onSnapshot(
      doc(db, 'creator_wallets', uid),
      (snap) => {
        if (snap.exists()) setCreatorWallet(snap.data() as CreatorWallet);
      },
      () => {}
    );

    // Check RBAC Admin eligibility (supports Google, verified Email/Password, and ID token claims)
    const providerEmails = firebaseUser.providerData
      .map((p) => (p.email || '').toLowerCase())
      .filter(Boolean);
    const primaryEmail = (firebaseUser.email || providerEmails[0] || '').toLowerCase();

    const activateAdmin = () => {
      if (!active) return;
      setIsAdmin(true);
      setNeedsAdminVerification(false);
      seedCommunityIfAdmin().catch(() => {});
      if (window.location.search.includes('admin=1') || window.location.hash === '#admin') {
        setSubView('admin');
      }
    };

    if (primaryEmail === BOOTSTRAPPED_ADMIN_EMAIL && firebaseUser.emailVerified) {
      activateAdmin();
    } else {
      firebaseUser
        .getIdTokenResult()
        .then((tokenRes) => {
          if (!active) return;
          const claimEmail = String(tokenRes.claims.email || primaryEmail).toLowerCase();
          const claimVerified = Boolean(tokenRes.claims.email_verified ?? firebaseUser.emailVerified);
          if (claimEmail === BOOTSTRAPPED_ADMIN_EMAIL && claimVerified) {
            activateAdmin();
            return;
          }
          if (claimEmail === BOOTSTRAPPED_ADMIN_EMAIL && !claimVerified) {
            setNeedsAdminVerification(true);
          } else {
            setNeedsAdminVerification(false);
          }
          return getDoc(doc(db, 'admins', uid)).then((snap) => {
            if (!active) return;
            const ok = snap.exists();
            setIsAdmin(ok);
            if (ok) {
              seedCommunityIfAdmin().catch(() => {});
              if (window.location.search.includes('admin=1') || window.location.hash === '#admin') {
                setSubView('admin');
              }
            }
          });
        })
        .catch(() => {
          if (active) setIsAdmin(false);
        });
    }

    return () => {
      active = false;
      window.clearTimeout(slowTimer);
      unsubProfile();
      unsubPrivate();
      unsubCreator();
      updateOnlinePresence(uid, 'offline');
    };
  }, [firebaseUser?.uid, firebaseUser?.email, firebaseUser?.emailVerified, profileRetryNonce]);

  // 3. Global Realtime Firestore Collections (only when authenticated & profile ready)
  useEffect(() => {
    if (!firebaseUser || !currentUser) return;

    const uUsers = onSnapshot(
      collection(db, 'users'),
      (s) => setUsers(s.docs.map((d) => d.data() as PublicProfile)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const uStreams = onSnapshot(
      collection(db, 'live_streams'),
      (s) => setLiveStreams(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LiveStream, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'live_streams')
    );

    const uAudio = onSnapshot(
      collection(db, 'audio_rooms'),
      (s) => setAudioRooms(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AudioRoom, 'id'>) }))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'audio_rooms')
    );

    const uGifts = onSnapshot(
      collection(db, 'gifts_catalog'),
      (s) => {
        if (!s.empty) {
          setGiftsCatalog(
            s.docs
              .map((d) => d.data() as GiftItem)
              .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
          );
        }
      },
      () => {}
    );

    const uPacks = onSnapshot(
      collection(db, 'coin_packages'),
      (s) => {
        if (!s.empty) {
          setCoinPackages(s.docs.map((d) => d.data() as CoinPackage).sort((a, b) => a.priceNgn - b.priceNgn));
        }
      },
      () => {}
    );

    const uSettings = onSnapshot(
      doc(db, 'platform_settings', 'config'),
      (s) => {
        if (s.exists()) setSettings(s.data() as PlatformSettings);
      },
      () => {}
    );

    const uFollows = onSnapshot(
      query(collection(db, 'follows'), where('followerId', '==', currentUser.uid)),
      (s) => setFollowingUids(new Set(s.docs.map((d) => (d.data() as { targetId: string }).targetId))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'follows')
    );

    const uBlocks = onSnapshot(
      query(collection(db, 'blocks'), where('blockerId', '==', currentUser.uid)),
      (s) => setBlockedUids(new Set(s.docs.map((d) => (d.data() as { blockedId: string }).blockedId))),
      (err) => handleFirestoreError(err, OperationType.LIST, 'blocks')
    );

    const uNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('userId', '==', currentUser.uid)),
      (s) => {
        const list = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
        list.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
          return tb - ta;
        });
        setNotifications(list);
      },
      () => {}
    );

    const uCalls = onSnapshot(
      query(collection(db, 'calls'), where('callerId', '==', currentUser.uid)),
      (s) => setCalls(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallRecord, 'id'>) }))),
      () => {}
    );

    return () => {
      uUsers();
      uStreams();
      uAudio();
      uGifts();
      uPacks();
      uSettings();
      uFollows();
      uBlocks();
      uNotifs();
      uCalls();
    };
  }, [firebaseUser?.uid, currentUser?.uid]);

  const usersMap = useMemo(() => {
    const map = new Map<string, PublicProfile>();
    users.forEach((u) => map.set(u.uid, u));
    return map;
  }, [users]);

  // 4. WebSocket Presence & Incoming Call Listener
  useEffect(() => {
    return realtime.subscribe((evt) => {
      if (evt.type === 'presence:list' && Array.isArray(evt.onlineUids)) {
        setOnlineUids(new Set(evt.onlineUids as string[]));
      }
      if (evt.type === 'call:invite' && typeof evt.fromUid === 'string' && typeof evt.callId === 'string') {
        const caller = usersMap.get(evt.fromUid) || {
          uid: evt.fromUid,
          username: 'member',
          displayName: String(evt.fromName || 'VIVID Member'),
          age: 22,
          country: 'Global',
          onlineStatus: 'online',
          isVerified: false,
          isSuspended: false,
          isVip: false,
          followersCount: 0,
          followingCount: 0,
          giftsReceivedCount: 0,
          referralCode: 'VIVID',
        };
        setActiveCall({
          callId: evt.callId,
          peer: caller,
          callType: evt.callType === 'voice' ? 'voice' : 'video',
          direction: 'incoming',
          status: 'ringing',
          ratePerMinCoins: Number(evt.ratePerMinCoins || 0),
        });
      }
    });
  }, [usersMap]);

  async function handleStartMessage(target: PublicProfile) {
    if (!currentUser) return;
    setModalProfile(null);
    const convId = await ensureConversationAndOpen(currentUser.uid, target.uid);
    setSelectedConversationId(convId);
    setSubView('main');
    setActiveTab('messages');
  }

  async function handleStartCall(target: PublicProfile, callType: 'video' | 'voice') {
    if (!currentUser) return;
    setModalProfile(null);
    const rate = target.callRatePerMin || 0;
    const coinBalance = privateInfo?.coinBalance || 0;
    if (rate > 0 && coinBalance < rate) {
      setSubView('wallet');
      return;
    }
    const callDoc = await addDoc(collection(db, 'calls'), {
      callerId: currentUser.uid,
      calleeId: target.uid,
      callerName: currentUser.displayName,
      calleeName: target.displayName,
      callType,
      status: 'ringing',
      ratePerMinCoins: rate,
      durationSec: 0,
      coinsCharged: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    realtime.send({
      type: 'call:invite',
      targetUid: target.uid,
      callId: callDoc.id,
      callType,
      ratePerMinCoins: rate,
    });
    await addDoc(collection(db, 'notifications'), {
      userId: target.uid,
      type: 'call',
      title: `Incoming ${callType} call`,
      body: `${currentUser.displayName} is calling you on VIVID.`,
      actorId: currentUser.uid,
      actorName: currentUser.displayName,
      isRead: false,
      createdAt: serverTimestamp(),
    });
    setActiveCall({
      callId: callDoc.id,
      peer: target,
      callType,
      direction: 'outgoing',
      status: 'ringing',
      ratePerMinCoins: rate,
    });
  }

  function triggerGiftBurst(giftName: string, iconKey: string, coinValue: number) {
    if (!currentUser) return;
    setGiftBurst({
      id: `${Date.now()}`,
      senderName: currentUser.displayName,
      giftName,
      iconKey,
      coinValue,
    });
    window.setTimeout(() => setGiftBurst(null), 2800);
  }

  if (!authReady || (firebaseUser && !profileChecked)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-slate-900 dark:bg-[#0B0F17] dark:text-white">
        <Loader2 className="h-8 w-8 animate-spin text-rose-600" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          {firebaseUser ? `Signing in as ${firebaseUser.email || 'member'}...` : 'Loading VIVID...'}
        </p>
        {loadingSlow && (
          <div className="mt-2 flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <p className="max-w-xs text-xs text-slate-500 dark:text-slate-400">
              Connection is taking longer than expected. You can retry loading your profile or sign out and try again.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setProfileRetryNonce((n) => n + 1)}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                Retry
              </button>
              {firebaseUser && (
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (firebaseUser && profileLoadError && !currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-[#0B0F17] dark:text-white">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-lg font-bold">Could not load your account</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{profileLoadError}</p>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => setProfileRetryNonce((n) => n + 1)}
              className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthScreen
        mode="login"
        firebaseUser={null}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onProfileCreated={() => {}}
      />
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        mode="onboarding"
        firebaseUser={firebaseUser}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onProfileCreated={() => {}}
      />
    );
  }

  if (currentUser.isSuspended) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-[#0B0F17]">
        <div className="max-w-md rounded-3xl border border-rose-200 bg-white p-6 text-center dark:border-rose-900 dark:bg-slate-900">
          <h2 className="font-display text-xl font-bold text-rose-600">Account Suspended</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Your VIVID account has been suspended by moderation. Contact support to appeal.
          </p>
        </div>
      </div>
    );
  }

  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const coinBalance = privateInfo?.coinBalance || 0;
  const blockedProfiles = Array.from(blockedUids)
    .map((id) => usersMap.get(id))
    .filter((x): x is PublicProfile => Boolean(x));

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'live', label: 'Live', icon: Radio },
    { id: 'messages', label: 'Messages', icon: MessageCircle },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Compact Sticky Top Bar (Single Row, Clean 3 Zones) */}
      <header className="sticky top-0 z-30 h-16 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F17]/90">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4 lg:px-6">
          <button
            onClick={() => { setSubView('main'); setActiveTab('home'); }}
            className="flex items-center gap-2 whitespace-nowrap shrink-0"
            aria-label="Home"
          >
            <img
              src="/assets/aistudio/vivia_cutout_78541c3d.png"
              alt="VIVIA Logo"
              className="h-9 sm:h-11 w-auto object-contain"
            />
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => { setSubView('main'); setActiveTab(item.id); }}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  subView === 'main' && activeTab === item.id
                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                    : ''
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isAdmin && (
              <button
                onClick={() => setSubView('admin')}
                className={`flex min-h-[36px] sm:min-h-[38px] items-center gap-1 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-colors ${
                  subView === 'admin'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                <Shield className="h-3.5 w-3.5 shrink-0" />
                <span>Admin</span>
              </button>
            )}
            {!isAdmin && needsAdminVerification && (
              <button
                onClick={async () => {
                  try {
                    await firebaseUser.reload();
                    await firebaseUser.getIdToken(true);
                    if (auth.currentUser?.emailVerified) {
                      setIsAdmin(true);
                      setNeedsAdminVerification(false);
                      setSubView('admin');
                    } else {
                      await sendEmailVerification(firebaseUser).catch(() => {});
                      setAdminVerifyNotice(
                        'Admin email verification sent to dabocity@gmail.com. Click the link in your inbox (or sign in with Google), then tap Refresh.'
                      );
                    }
                  } catch {
                    setAdminVerifyNotice('Verify dabocity@gmail.com in your inbox or sign in with Google to unlock Super Admin.');
                  }
                }}
                className="flex min-h-[36px] sm:min-h-[38px] items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 sm:px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <Shield className="h-3.5 w-3.5 shrink-0" />
                <span>Unlock Admin</span>
              </button>
            )}
            <button
              type="button"
              disabled={headerGeoBusy}
              onClick={async () => {
                const hasLoc = currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined;
                if (hasLoc) {
                  setLocationModalReason('nearby');
                  return;
                }
                setHeaderGeoBusy(true);
                try {
                  const coords = await requestBrowserGeolocation();
                  setCurrentUser((prev) =>
                    prev ? { ...prev, coarseLat: coords.coarseLat, coarseLng: coords.coarseLng } : prev
                  );
                  startDeviceGpsWatch((updated) => {
                    saveUserCoarseLocation(currentUser.uid, updated).catch(() => {});
                  });
                  await Promise.race([
                    saveUserCoarseLocation(currentUser.uid, coords).catch(() => {}),
                    new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
                  ]);
                } catch {
                  setLocationModalReason('nearby');
                } finally {
                  setHeaderGeoBusy(false);
                }
              }}
              aria-label={
                currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined
                  ? 'Device GPS Location Active'
                  : 'Enable Device GPS Location'
              }
              title={
                currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined
                  ? 'Device GPS Location Active'
                  : 'Enable Device GPS Location'
              }
              className={`relative flex min-h-[36px] min-w-[36px] sm:min-h-[38px] sm:min-w-[38px] items-center justify-center rounded-xl border transition-colors ${
                currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400'
                  : 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400'
              }`}
            >
              {headerGeoBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MapPin className="h-4 w-4" />
              )}
              <span
                className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                  currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined
                    ? 'bg-emerald-500'
                    : 'bg-rose-500'
                }`}
              />
            </button>
            <button
              onClick={() => setSubView('wallet')}
              className="flex min-h-[36px] sm:min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:px-3 font-mono-num text-xs font-semibold hover:border-amber-400 dark:border-slate-800 dark:bg-slate-900"
            >
              <Coins className="h-3.5 w-3.5 text-amber-500" />
              <span>{coinBalance.toLocaleString()}</span>
            </button>
            <button
              onClick={() => setSubView('notifications')}
              aria-label="Notifications"
              className="relative flex min-h-[38px] min-w-[38px] sm:min-h-[40px] sm:min-w-[40px] items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Bell className="h-5 w-5" />
              {unreadNotifCount > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-rose-600" />
              )}
            </button>
            <button
              onClick={() => setIsDark((d) => !d)}
              aria-label="Toggle theme"
              className="hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-5 w-5 text-amber-400" /> : <Moon className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Workspace (Desktop Rail + Wide Content Canvas) */}
      <div className="mx-auto flex max-w-[1440px] gap-6 px-4 pb-24 pt-6 lg:px-6 lg:pb-10">
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden w-56 shrink-0 flex-col justify-between lg:flex">
          <div className="sticky top-20 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = subView === 'main' && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => { setSubView('main'); setActiveTab(item.id); }}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="my-3 border-t border-slate-200 dark:border-slate-800" />

            <button
              onClick={() => setSubView('wallet')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                subView === 'wallet'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Wallet className="h-4 w-4" />
              <span>Wallet &amp; Gifts</span>
            </button>
            <button
              onClick={() => setSubView('referrals')}
              className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                subView === 'referrals'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-900'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>Referrals</span>
            </button>
            {isAdmin && (
              <button
                onClick={() => setSubView('admin')}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                  subView === 'admin'
                    ? 'bg-rose-600 text-white'
                    : 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30'
                }`}
              >
                <Shield className="h-4 w-4" />
                <span>Admin Console</span>
              </button>
            )}
            {!isAdmin && needsAdminVerification && (
              <button
                onClick={async () => {
                  await firebaseUser.reload();
                  await firebaseUser.getIdToken(true);
                  if (auth.currentUser?.emailVerified) {
                    setIsAdmin(true);
                    setNeedsAdminVerification(false);
                    setSubView('admin');
                  } else {
                    await sendEmailVerification(firebaseUser).catch(() => {});
                    setAdminVerifyNotice(
                      'Verification email sent to dabocity@gmail.com. Verify your email or sign in with Google to open the Super Admin Console.'
                    );
                  }
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 text-sm font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <Shield className="h-4 w-4" />
                <span>Unlock Admin Console</span>
              </button>
            )}
          </div>
        </aside>

        {/* Active View Canvas */}
        <main className="min-w-0 flex-1">
          {adminVerifyNotice && !isAdmin && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <span>{adminVerifyNotice}</span>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    await firebaseUser.reload();
                    await firebaseUser.getIdToken(true);
                    if (auth.currentUser?.emailVerified) {
                      setIsAdmin(true);
                      setNeedsAdminVerification(false);
                      setAdminVerifyNotice('');
                      setSubView('admin');
                    }
                  }}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white"
                >
                  Refresh Status
                </button>
                <button
                  onClick={() => setAdminVerifyNotice('')}
                  className="rounded-lg border border-amber-300 px-3 py-1.5 font-semibold"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {subView === 'wallet' || subView === 'referrals' ? (
            <WalletAndReferrals
              initialSection={subView}
              currentUser={currentUser}
              privateInfo={privateInfo}
              creatorWallet={creatorWallet}
              coinPackages={coinPackages}
              giftsCatalog={giftsCatalog}
              settings={settings}
            />
          ) : subView === 'notifications' ? (
            <ProfileAndNotifications
              mode="notifications"
              currentUser={currentUser}
              privateInfo={privateInfo}
              notifications={notifications}
              blockedProfiles={blockedProfiles}
              isAdmin={isAdmin}
              isDark={isDark}
              onToggleTheme={() => setIsDark((d) => !d)}
              onOpenWallet={() => setSubView('wallet')}
              onOpenReferrals={() => setSubView('referrals')}
              onOpenAdmin={() => setSubView('admin')}
              onOpenCallHistory={() => setShowCallHistory(true)}
              onUnblocked={() => {}}
            />
          ) : subView === 'admin' && isAdmin ? (
            <AdminDashboard
              currentUser={currentUser}
              users={users}
              liveStreams={liveStreams}
              audioRooms={audioRooms}
              giftsCatalog={giftsCatalog}
              coinPackages={coinPackages}
              settings={settings}
            />
          ) : activeTab === 'home' || activeTab === 'discover' ? (
            <HomeAndDiscover
              mode={activeTab}
              currentUser={currentUser}
              users={users}
              liveStreams={liveStreams}
              audioRooms={audioRooms}
              onlineUids={onlineUids}
              blockedUids={blockedUids}
              onSelectUser={setModalProfile}
              onMessageUser={handleStartMessage}
              onOpenStream={(s) => {
                setSelectedAudioRoom(null);
                setSelectedStream(s);
                setActiveTab('live');
              }}
              onOpenAudioRoom={(r) => {
                setSelectedStream(null);
                setSelectedAudioRoom(r);
                setActiveTab('live');
              }}
              onGoLiveTab={() => setActiveTab('live')}
              onRequireLocation={setLocationModalReason}
              onLocationEnabled={(coords) => {
                setCurrentUser((prev) =>
                  prev ? { ...prev, coarseLat: coords.coarseLat, coarseLng: coords.coarseLng } : prev
                );
              }}
            />
          ) : activeTab === 'live' ? (
            <LiveStage
              currentUser={currentUser}
              users={users}
              usersMap={usersMap}
              liveStreams={liveStreams}
              audioRooms={audioRooms}
              giftsCatalog={giftsCatalog}
              settings={settings}
              coinBalance={coinBalance}
              followingUids={followingUids}
              selectedStream={selectedStream}
              selectedAudioRoom={selectedAudioRoom}
              onSelectStream={setSelectedStream}
              onSelectAudioRoom={setSelectedAudioRoom}
              onGiftSuccess={(name, icon, val) => triggerGiftBurst(name, icon, val)}
              onFollowChanged={() => {}}
              onOpenWallet={() => setSubView('wallet')}
              onRequireLocation={setLocationModalReason}
            />
          ) : activeTab === 'messages' ? (
            <MessengerView
              currentUser={currentUser}
              usersMap={usersMap}
              onlineUids={onlineUids}
              blockedUids={blockedUids}
              selectedConversationId={selectedConversationId}
              onSelectConversation={setSelectedConversationId}
              onStartCall={handleStartCall}
              onSelectUser={setModalProfile}
            />
          ) : (
            <ProfileAndNotifications
              mode="profile"
              currentUser={currentUser}
              privateInfo={privateInfo}
              notifications={notifications}
              blockedProfiles={blockedProfiles}
              isAdmin={isAdmin}
              isDark={isDark}
              onToggleTheme={() => setIsDark((d) => !d)}
              onOpenWallet={() => setSubView('wallet')}
              onOpenReferrals={() => setSubView('referrals')}
              onOpenAdmin={() => setSubView('admin')}
              onOpenCallHistory={() => setShowCallHistory(true)}
              onUnblocked={() => {}}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed 5-Tab Bottom Navigation (Home · Discover · Live · Messages · Profile) */}
      <nav
        aria-label="Primary mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 items-center border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-[#0B0F17]/95"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = subView === 'main' && activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => { setSubView('main'); setActiveTab(item.id); }}
              className={`flex min-h-[48px] flex-col items-center justify-center transition-colors ${
                active ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-1 text-[10px] font-semibold tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Real-Time Overlays */}
      {modalProfile && (
        <ProfileModal
          profile={modalProfile}
          currentUser={currentUser}
          coinBalance={coinBalance}
          isFollowing={followingUids.has(modalProfile.uid)}
          isBlocked={blockedUids.has(modalProfile.uid)}
          isOnline={onlineUids.has(modalProfile.uid)}
          giftsCatalog={giftsCatalog}
          settings={settings}
          onClose={() => setModalProfile(null)}
          onMessage={handleStartMessage}
          onStartCall={handleStartCall}
          onGiftSuccess={(name, icon, val) => triggerGiftBurst(name, icon, val)}
          onFollowChanged={() => {}}
          onBlockChanged={() => {}}
          onOpenWallet={() => {
            setModalProfile(null);
            setSubView('wallet');
          }}
        />
      )}

      {activeCall && (
        <CallOverlay
          session={activeCall}
          currentUser={currentUser}
          coinBalance={coinBalance}
          onClose={() => setActiveCall(null)}
        />
      )}

      {showCallHistory && (
        <CallHistoryModal
          calls={calls}
          currentUserId={currentUser.uid}
          onClose={() => setShowCallHistory(false)}
        />
      )}

      {locationModalReason && (
        <LocationModal
          uid={currentUser.uid}
          currentCity={currentUser.city}
          currentCountry={currentUser.country}
          isActive={currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined}
          reason={locationModalReason}
          onSuccess={(coords) => {
            setCurrentUser((prev) =>
              prev ? { ...prev, coarseLat: coords.coarseLat, coarseLng: coords.coarseLng } : prev
            );
            setLocationModalReason(null);
          }}
          onClose={() => setLocationModalReason(null)}
        />
      )}

      <GiftCelebrationOverlay burst={giftBurst} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VividAppInner />
    </ErrorBoundary>
  );
}
