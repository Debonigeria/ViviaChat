import React, { useState, useEffect, useCallback, useRef } from 'react';
import { MapPin, Navigation, X, Loader2, AlertCircle, ExternalLink, ShieldAlert } from 'lucide-react';
import {
  GeolocationAccessError,
  getGeoPermissionState,
  isEmbeddedIframe,
  requestBrowserGeolocation,
  saveUserCoarseLocation,
  startDeviceGpsWatch,
} from '../lib/location';

interface LocationModalProps {
  uid: string;
  currentCity?: string;
  currentCountry?: string;
  isActive?: boolean;
  reason?: 'discover' | 'golive' | 'nearby';
  onSuccess: (coords: { coarseLat: number; coarseLng: number }) => void;
  onClose: () => void;
}

export function LocationModal({
  uid,
  isActive = false,
  reason = 'nearby',
  onSuccess,
  onClose,
}: LocationModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorReason, setErrorReason] = useState<string>('');
  const [activated, setActivated] = useState(isActive);
  const inFlightRef = useRef(false);

  const heading =
    reason === 'golive'
      ? 'Enable Location to Go Live'
      : reason === 'discover'
      ? 'Enable Location to Discover People'
      : 'Enable Device GPS Location';

  const subtitle =
    reason === 'golive'
      ? 'Device GPS location must be enabled before starting a live video broadcast or audio room.'
      : reason === 'discover'
      ? 'Device GPS location must be enabled to find people nearby and browse the live directory.'
      : 'Allow device GPS location access to discover members closest to you and go live.';

  const activateGps = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    setErrorReason('');
    try {
      const coords = await requestBrowserGeolocation();
      // Start active hardware GPS watch so the phone's GPS icon stays activated
      startDeviceGpsWatch((updated) => {
        saveUserCoarseLocation(uid, updated).catch(() => {});
      });
      // Bound Firestore ACK wait to 2.5s so slow mobile networks never stall the modal
      await Promise.race([
        saveUserCoarseLocation(uid, coords).catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
      ]);
      setActivated(true);
      onSuccess(coords);
    } catch (err) {
      if (err instanceof GeolocationAccessError) {
        setError(err.message);
        setErrorReason(err.reason);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to detect device GPS location.');
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }, [uid, onSuccess]);

  // Auto-detect if user changes browser site Location permission from Blocked -> Allow
  useEffect(() => {
    let cancelled = false;
    let permStatus: PermissionStatus | null = null;

    const tryAutoActivateIfGranted = async () => {
      if (cancelled || inFlightRef.current || activated) return;
      const state = await getGeoPermissionState();
      if (!cancelled && state === 'granted') {
        activateGps();
      }
    };

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          status.onchange = () => {
            if (!cancelled && status.state === 'granted') {
              activateGps();
            }
          };
        })
        .catch(() => {});
    }

    window.addEventListener('focus', tryAutoActivateIfGranted);
    document.addEventListener('visibilitychange', tryAutoActivateIfGranted);
    return () => {
      cancelled = true;
      if (permStatus) permStatus.onchange = null;
      window.removeEventListener('focus', tryAutoActivateIfGranted);
      document.removeEventListener('visibilitychange', tryAutoActivateIfGranted);
    };
  }, [activateGps, activated]);

  const inIframe = isEmbeddedIframe();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                activated
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
                  : 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
              }`}
            >
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold">{heading}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activated
                  ? 'Device GPS location is active (~1 km coarse privacy).'
                  : 'Only coarse ~1 km GPS area is stored for privacy.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{subtitle}</p>

        {error && (
          <div className="mt-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-start gap-2">
              {errorReason === 'site_denied' ? (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{error}</span>
            </div>
            {errorReason === 'site_denied' && (
              <p className="pl-6 text-[11px] opacity-90">
                Once you switch Location to <strong>Allow</strong> in the shield icon menu, this app will activate GPS automatically.
              </p>
            )}
            {(errorReason === 'timeout' || errorReason === 'unavailable' || errorReason === 'os_or_permission_denied') && (
              <ul className="list-disc space-y-1 pl-9 text-[11px] opacity-90">
                <li>Turn ON your phone&apos;s <strong>Location / GPS</strong> toggle in Quick Settings.</li>
                <li>In Android <strong>Settings → Apps → Opera → Permissions</strong>, allow <strong>Location</strong>.</li>
                <li>If using Opera&apos;s built-in VPN, turn it off temporarily so GPS can lock.</li>
              </ul>
            )}
          </div>
        )}

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={activateGps}
            className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-60 transition-colors ${
              activated ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
            <span>
              {busy
                ? 'Activating Device GPS...'
                : activated
                ? 'Device GPS Active (Tap to Refresh)'
                : 'Allow Device GPS Location'}
            </span>
          </button>

          {inIframe && errorReason === 'iframe_blocked' && (
            <a
              href={typeof window !== 'undefined' ? window.location.href : '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <ExternalLink className="h-4 w-4" />
              <span>Open Full Page to Allow GPS</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
