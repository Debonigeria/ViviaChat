import React, { useState, useEffect } from 'react';
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  ConfirmationResult,
  User,
} from 'firebase/auth';
import {
  doc,
  collection,
  query,
  where,
  getDocs,
  writeBatch,
  serverTimestamp,
  addDoc,
} from 'firebase/firestore';
import {
  Mail,
  Phone,
  Lock,
  ArrowRight,
  Camera,
  Check,
  AlertCircle,
  Loader2,
  Sun,
  Moon,
  ShieldCheck,
} from 'lucide-react';
import { auth, db, googleAuthProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadMediaFile } from '../lib/api';
import type { GenderOption } from '../types';

const INTEREST_OPTIONS = [
  'Afrobeats',
  'Live Music',
  'Languages',
  'Travel',
  'Photography',
  'Tech',
  'Gaming',
  'Cinema',
  'Fitness',
  'Comedy',
  'Podcasts',
  'Cooking',
];

const COUNTRY_OPTIONS = [
  'Nigeria',
  'United Kingdom',
  'United States',
  'Ghana',
  'Kenya',
  'South Africa',
  'Canada',
  'Brazil',
  'Japan',
  'France',
  'Germany',
  'India',
];

interface AuthScreenProps {
  mode: 'login' | 'onboarding';
  firebaseUser: User | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onProfileCreated: () => void;
}

export function AuthScreen({
  mode,
  firebaseUser,
  isDark,
  onToggleTheme,
  onProfileCreated,
}: AuthScreenProps) {
  const [authTab, setAuthTab] = useState<'google' | 'email' | 'phone' | 'recover'>('google');
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('+234');
  const [otpCode, setOtpCode] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [waitingPopup, setWaitingPopup] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [emailVerifiedNow, setEmailVerifiedNow] = useState(Boolean(firebaseUser?.emailVerified));

  // Onboarding state
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [gender, setGender] = useState<GenderOption>('Prefer not to say');
  const [age, setAge] = useState('22');
  const [country, setCountry] = useState('Nigeria');
  const [city, setCity] = useState('Lagos');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>(['Afrobeats', 'Travel', 'Languages']);
  const [avatarUrl, setAvatarUrl] = useState('/src/assets/images/vivid_creator_amara_1796291848817.jpg');
  const [coverUrl, setCoverUrl] = useState('/src/assets/images/vivid_live_stage_1796291850401.jpg');
  const [referralInput, setReferralInput] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) setReferralInput(ref.toUpperCase());

    getRedirectResult(auth).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : '';
      if (msg) setError(msg);
    });
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      setEmailVerifiedNow(Boolean(firebaseUser.emailVerified));
      const baseName = firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'member';
      setDisplayName((prev) => prev || baseName);
      setUsername((prev) =>
        prev ||
        baseName
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '')
          .slice(0, 18) ||
        `vivid_${firebaseUser.uid.slice(0, 6)}`
      );
      if (firebaseUser.photoURL && !avatarUrl.startsWith('/api/uploads')) {
        setAvatarUrl(firebaseUser.photoURL);
      }
    }
  }, [firebaseUser]);

  async function handleGoogleLogin() {
    setError('');
    setNotice('');
    setLoading(true);
    setWaitingPopup(false);
    const stallTimer = window.setTimeout(() => {
      setWaitingPopup(true);
    }, 6000);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (code === 'auth/popup-blocked' && !isInIframe) {
        await signInWithRedirect(auth, googleAuthProvider);
        return;
      }
      if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the Google sign-in popup inside the preview window. Allow popups or open VIVID in a new tab below.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Google sign-in popup was closed before completing. Try again or open VIVID in a new tab.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(`Domain "${window.location.hostname}" is not authorized in Firebase Auth settings.`);
      } else if (code === 'auth/operation-not-allowed') {
        setError('Google Sign-In is not enabled in Firebase Authentication -> Sign-in method.');
      } else {
        setError(msg);
      }
    } finally {
      window.clearTimeout(stallTimer);
      setWaitingPopup(false);
      setLoading(false);
    }
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isRegister) {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(cred.user).catch(() => {});
        setNotice('Account created. Check your inbox to verify your email.');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not enabled yet in Firebase Console for this project. Enable it under Authentication -> Sign-in method, or use Google Sign-In.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordReset(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice('Password recovery link sent to your email.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSendPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const container = document.getElementById('vivid-recaptcha');
      if (!container) throw new Error('Verification container missing.');
      const verifier = new RecaptchaVerifier(auth, container, { size: 'invisible' });
      const result = await signInWithPhoneNumber(auth, phone.trim(), verifier);
      setConfirmationResult(result);
      setNotice('6-digit SMS code sent.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Phone verification failed.';
      if (msg.includes('operation-not-allowed') || msg.includes('billing')) {
        setError(
          'Phone Auth requires enabling the Phone provider in Firebase Console. You can sign in with Google now and verify your phone inside Profile Settings.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyPhoneOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmationResult) return;
    setError('');
    setLoading(true);
    try {
      await confirmationResult.confirm(otpCode.trim());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadImage(file: File, target: 'avatar' | 'cover') {
    setUploadingMedia(true);
    setError('');
    try {
      const url = await uploadMediaFile(file);
      if (target === 'avatar') setAvatarUrl(url);
      else setCoverUrl(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingMedia(false);
    }
  }

  function toggleInterest(tag: string) {
    setInterests((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= 10) return prev;
      return [...prev, tag];
    });
  }

  async function handleCompleteOnboarding(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    setError('');
    const parsedAge = Number(age);
    if (!Number.isFinite(parsedAge) || parsedAge < 18 || parsedAge > 120) {
      setError('You must be at least 18 years old to join VIVID.');
      return;
    }
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
    if (cleanUsername.length < 2) {
      setError('Username must be at least 2 alphanumeric characters.');
      return;
    }
    setLoading(true);
    const uid = firebaseUser.uid;
    const myRefCode = `VIVID-${uid.slice(0, 6).toUpperCase()}`;

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', uid), {
        uid,
        username: cleanUsername,
        displayName: displayName.trim() || cleanUsername,
        avatarUrl,
        coverUrl,
        bio: bio.trim(),
        gender,
        age: parsedAge,
        country,
        city: city.trim() || 'Lagos',
        interests,
        onlineStatus: 'online',
        isVerified: false,
        isSuspended: false,
        isVip: false,
        isPromoted: false,
        callRatePerMin: 0,
        followersCount: 0,
        followingCount: 0,
        giftsReceivedCount: 0,
        referralCode: myRefCode,
        lastSeenAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: firebaseUser.email || '',
        phone: firebaseUser.phoneNumber || '',
        phoneVerified: Boolean(firebaseUser.phoneNumber),
        emailVerified: firebaseUser.emailVerified,
        coinBalance: 0,
        creatorDiamonds: 0,
        creatorEarningsNgn: 0,
        referralEarningsCoins: 0,
        referredByCode: referralInput.trim().toUpperCase(),
        referralCount: 0,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'creator_wallets', uid), {
        creatorId: uid,
        diamondsBalance: 0,
        earningsNgn: 0,
        totalGiftsReceived: 0,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      // Track referral registration if valid referral code was entered
      if (referralInput.trim().length >= 4) {
        const q = query(
          collection(db, 'users'),
          where('referralCode', '==', referralInput.trim().toUpperCase())
        );
        const matches = await getDocs(q);
        if (!matches.empty) {
          const referrer = matches.docs[0];
          if (referrer.id !== uid) {
            await addDoc(collection(db, 'referrals'), {
              referrerId: referrer.id,
              referredUserId: uid,
              referredName: displayName.trim() || cleanUsername,
              codeUsed: referralInput.trim().toUpperCase(),
              rewardCoins: 50,
              status: 'qualified',
              createdAt: serverTimestamp(),
            });
            await addDoc(collection(db, 'notifications'), {
              userId: referrer.id,
              type: 'referral',
              title: 'New Referral Joined',
              body: `${displayName.trim() || cleanUsername} joined using your code. Claim +50 bonus coins in Referrals.`,
              actorId: uid,
              actorName: displayName.trim() || cleanUsername,
              isRead: false,
              createdAt: serverTimestamp(),
            });
          }
        }
      }

      onProfileCreated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      if (msg.includes('Missing or insufficient permissions') && firebaseUser.email && !firebaseUser.emailVerified) {
        setError('Please verify your email address first using the link sent to your inbox, then click "I Verified — Refresh".');
      } else {
        setError(msg);
      }
      try {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      } catch {
        // Logged via handleFirestoreError
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRefreshVerification() {
    if (!firebaseUser) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      const refreshed = Boolean(auth.currentUser?.emailVerified);
      setEmailVerifiedNow(refreshed);
      if (refreshed) {
        setNotice('Email verified! You can now enter VIVID.');
      } else {
        setError('Email is still unverified. Click the verification link in your inbox, then press refresh again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh verification status.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <header className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-4">
        <img
          src="/assets/aistudio/vivia_cutout_78541c3d.png"
          alt="VIVIA Logo"
          className="h-14 w-auto object-contain shrink-0"
        />
        <button
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
        >
          {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </button>
      </header>

      <main className="mx-auto grid max-w-[1280px] grid-cols-1 items-stretch gap-8 px-4 pb-12 pt-2 lg:grid-cols-12 lg:px-6">
        {/* Editorial Left Showcase */}
        <div className="relative hidden overflow-hidden rounded-3xl border border-slate-200 bg-slate-900 lg:col-span-6 lg:block dark:border-slate-800">
          <img
            src="/src/assets/images/vivid_creator_amara_1796291848817.jpg"
            alt="VIVID live creator showcase"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-8 text-white">
            <p className="text-xs font-medium tracking-wide text-rose-300">
              Global Social · Live Audio · Video Broadcasts
            </p>
            <h1 className="mt-2 max-w-md font-display text-4xl font-bold leading-tight text-balance">
              Meet real friends across borders in live rooms.
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-200">
              Host live video stages, join multi-seat audio salons, call privately in HD, and monetize your community with instant Paystack &amp; Flutterwave coin top-ups.
            </p>
          </div>
        </div>

        {/* Right Form Card */}
        <div className="flex flex-col justify-center lg:col-span-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            {mode === 'login' ? (
              <>
                <div className="mb-4 flex items-center gap-3">
                  <img
                    src="/assets/aistudio/vivia_cutout_78541c3d.png"
                    alt="VIVIA Logo"
                    className="h-14 w-auto object-contain"
                  />
                </div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-balance">
                  Welcome back
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Sign in or create an account to explore live rooms and connect worldwide.
                </p>

                {/* Method Switcher */}
                <div className="mt-5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
                  <button
                    type="button"
                    onClick={() => { setAuthTab('google'); setError(''); }}
                    className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      authTab === 'google'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    Google
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAuthTab('email'); setError(''); }}
                    className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      authTab === 'email' || authTab === 'recover'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    Email
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAuthTab('phone'); setError(''); }}
                    className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      authTab === 'phone'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    Phone OTP
                  </button>
                </div>

                {error && (
                  <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {notice && (
                  <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}

                {authTab === 'google' && (
                  <div className="mt-6 space-y-4">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleLogin}
                      className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" />
                          <span>Completing Google Sign-In...</span>
                        </>
                      ) : (
                        <>
                          <span>Continue with Google</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </button>

                    {waitingPopup && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        <p>
                          Waiting for the Google sign-in window. If the popup did not finish inside this embedded view, reset and try again or open VIVID in a new tab.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setLoading(false);
                              setWaitingPopup(false);
                            }}
                            className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
                          >
                            Reset Button
                          </button>
                          <a
                            href={typeof window !== 'undefined' ? window.location.href : '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                          >
                            Open in New Tab
                          </a>
                        </div>
                      </div>
                    )}

                    {isInIframe && !waitingPopup && (
                      <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                        Using embedded preview?{' '}
                        <a
                          href={typeof window !== 'undefined' ? window.location.href : '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        >
                          Open in a dedicated tab
                        </a>{' '}
                        if your browser restricts popups.
                      </p>
                    )}

                    <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                      Instant verified access. Supports creator payouts, live rooms, and HD calling.
                    </p>
                  </div>
                )}

                {authTab === 'email' && (
                  <form onSubmit={handleEmailAuth} className="mt-5 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Email Address
                      </label>
                      <div className="relative mt-1.5">
                        <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Password
                      </label>
                      <div className="relative mt-1.5">
                        <Lock className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors"
                    >
                      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>{isRegister ? 'Create Email Account' : 'Sign In with Email'}</span>
                    </button>
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => setIsRegister((v) => !v)}
                        className="font-medium text-rose-600 hover:underline dark:text-rose-400"
                      >
                        {isRegister ? 'Already have an account? Sign in' : 'New to VIVID? Register'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthTab('recover')}
                        className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        Forgot password?
                      </button>
                    </div>
                  </form>
                )}

                {authTab === 'recover' && (
                  <form onSubmit={handlePasswordReset} className="mt-5 space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Account Email
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="min-h-[48px] w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-rose-600 dark:hover:bg-rose-700 transition-colors"
                    >
                      Send Recovery Link
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthTab('email')}
                      className="text-xs font-medium text-slate-500 hover:underline"
                    >
                      Back to Email Sign In
                    </button>
                  </form>
                )}

                {authTab === 'phone' && (
                  <div className="mt-5 space-y-4">
                    <div id="vivid-recaptcha" />
                    {!confirmationResult ? (
                      <form onSubmit={handleSendPhoneOtp} className="space-y-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                            Phone Number (International Format)
                          </label>
                          <div className="relative mt-1.5">
                            <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                            <input
                              type="tel"
                              required
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              placeholder="+2348012345678"
                              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm font-mono-num outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                            />
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={loading}
                          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors"
                        >
                          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                          <span>Send OTP Code</span>
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyPhoneOtp} className="space-y-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                            6-Digit OTP Code
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value)}
                            placeholder="123456"
                            className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-center font-mono-num text-lg tracking-widest outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={loading}
                          className="min-h-[48px] w-full rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700"
                        >
                          Verify &amp; Continue
                        </button>
                      </form>
                    )}
                  </div>
                )}

                <div className="mt-6 flex items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>18+ verified community · Encrypted messaging · Server-verified payments</span>
                </div>
              </>
            ) : (
              /* ONBOARDING PROFILE CREATION */
              <form onSubmit={handleCompleteOnboarding} className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold">Complete your VIVID profile</h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Set up your identity, interests, and age verification (18+) to enter live rooms.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => signOut(auth)}
                    className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Switch Account
                  </button>
                </div>

                {firebaseUser?.email && !emailVerifiedNow && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <p className="font-semibold">Verify your email ({firebaseUser.email}) to activate your account.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await sendEmailVerification(firebaseUser);
                            setNotice('Verification email sent. Check your inbox and spam folder.');
                          } catch (e) {
                            setError(e instanceof Error ? e.message : 'Unable to send verification email.');
                          }
                        }}
                        className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
                      >
                        Resend Email
                      </button>
                      <button
                        type="button"
                        onClick={handleRefreshVerification}
                        className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                      >
                        I Verified — Refresh
                      </button>
                    </div>
                  </div>
                )}

                {notice && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}

                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                {/* Cover & Avatar Uploads */}
                <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                  <div className="relative h-28 w-full bg-slate-200 dark:bg-slate-800">
                    <img src={coverUrl} alt="Cover preview" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    <label className="absolute right-2.5 top-2.5 flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-black/65 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm hover:bg-black/80">
                      <Camera className="h-3.5 w-3.5" />
                      <span>Cover</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => e.target.files?.[0] && handleUploadImage(e.target.files[0], 'cover')}
                      />
                    </label>
                  </div>
                  <div className="flex items-end gap-4 px-4 pb-4 pt-2">
                    <div className="relative -mt-10 h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-4 border-white bg-slate-100 dark:border-slate-900">
                      <img src={avatarUrl} alt="Avatar preview" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                      <label className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/35 opacity-0 hover:opacity-100 transition-opacity">
                        <Camera className="h-5 w-5 text-white" />
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => e.target.files?.[0] && handleUploadImage(e.target.files[0], 'avatar')}
                        />
                      </label>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {uploadingMedia ? 'Uploading photo...' : 'Tap photo or cover to upload custom JPEG/PNG'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Display Name</label>
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Username</label>
                    <input
                      type="text"
                      required
                      maxLength={32}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Age (18+ required)</label>
                    <input
                      type="number"
                      min={18}
                      max={120}
                      required
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-mono-num outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Gender</label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value as GenderOption)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                    >
                      <option value="Woman">Woman</option>
                      <option value="Man">Man</option>
                      <option value="Non-binary">Non-binary</option>
                      <option value="Prefer not to say">Prefer not to say</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Country</label>
                    <select
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                    >
                      {COUNTRY_OPTIONS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">City</label>
                    <input
                      type="text"
                      maxLength={64}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium">Bio</label>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Share what languages you speak, music you love, or topics you enjoy..."
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium">Interests (select up to 10)</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {INTEREST_OPTIONS.map((tag) => {
                      const active = interests.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleInterest(tag)}
                          className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'border-rose-600 bg-rose-600 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium">Referral Code (optional)</label>
                  <input
                    type="text"
                    maxLength={24}
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value)}
                    placeholder="e.g. VIVID-AMARA1"
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-sm uppercase outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || uploadingMedia}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors"
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Enter VIVID</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
