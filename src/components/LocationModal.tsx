import React, { useState } from 'react';
import { MapPin, Navigation, X, Loader2, AlertCircle } from 'lucide-react';
import { requestBrowserGeolocation, saveUserCoarseLocation } from '../lib/location';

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
  const [activated, setActivated] = useState(isActive);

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

  async function handleGpsEnable() {
    setBusy(true);
    setError('');
    try {
      const coords = await requestBrowserGeolocation();
      await saveUserCoarseLocation(uid, coords);
      setActivated(true);
      onSuccess(coords);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to detect device GPS location.');
    } finally {
      setBusy(false);
    }
  }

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
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5">
          <button
            type="button"
            disabled={busy}
            onClick={handleGpsEnable}
            className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-60 transition-colors ${
              activated ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
            <span>
              {busy
                ? 'Reading Device GPS...'
                : activated
                ? 'Refresh Device GPS Location'
                : 'Allow Device GPS Location'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
