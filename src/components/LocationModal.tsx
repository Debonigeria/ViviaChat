import React, { useState } from 'react';
import { MapPin, Navigation, Globe, X, Loader2, Check, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  MAJOR_CITIES,
  requestBrowserGeolocation,
  saveUserCoarseLocation,
} from '../lib/location';

interface LocationModalProps {
  uid: string;
  currentCity?: string;
  currentCountry?: string;
  reason?: 'discover' | 'golive' | 'nearby';
  onSuccess: (coords: { coarseLat: number; coarseLng: number; city?: string; country?: string }) => void;
  onClose: () => void;
}

export function LocationModal({
  uid,
  currentCity,
  currentCountry,
  reason = 'nearby',
  onSuccess,
  onClose,
}: LocationModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selectedCityIdx, setSelectedCityIdx] = useState(() => {
    const idx = MAJOR_CITIES.findIndex(
      (c) => c.city.toLowerCase() === (currentCity || '').toLowerCase()
    );
    return idx >= 0 ? idx : 0;
  });

  const heading =
    reason === 'golive'
      ? 'Enable Location to Go Live'
      : reason === 'discover'
      ? 'Enable Location to Discover People'
      : 'Enable Location & Nearby Discovery';

  const subtitle =
    reason === 'golive'
      ? 'Location must be enabled before starting a live video broadcast or audio room.'
      : reason === 'discover'
      ? 'Location must be enabled to find people nearby and browse the live directory.'
      : 'Allow location access to discover members closest to your region and go live.';

  async function handleGpsEnable() {
    setBusy(true);
    setError('');
    try {
      const coords = await requestBrowserGeolocation();
      await saveUserCoarseLocation(uid, coords);
      onSuccess(coords);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to detect GPS location.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApproxDetect() {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{
        city: string;
        country: string;
        coarseLat: number;
        coarseLng: number;
      }>('/api/location/approximate');
      await saveUserCoarseLocation(uid, res);
      onSuccess(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Automatic region lookup failed. Pick your city below.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCity() {
    const preset = MAJOR_CITIES[selectedCityIdx];
    if (!preset) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        coarseLat: preset.lat,
        coarseLng: preset.lng,
        city: preset.city,
        country: preset.country,
      };
      await saveUserCoarseLocation(uid, payload);
      onSuccess(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save city location.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold">{heading}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Only coarse ~1 km area is stored for privacy.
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

        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleGpsEnable}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 transition-colors"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
            <span>Allow Device GPS Location</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleApproxDetect}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Globe className="h-4 w-4 text-sky-500" />
            <span>Auto-Detect Region (if GPS is blocked)</span>
          </button>
        </div>

        <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Or confirm your city ({currentCity ? `current: ${currentCity}, ${currentCountry || ''}` : 'select city'})
          </label>
          <div className="mt-2 flex gap-2">
            <select
              value={selectedCityIdx}
              onChange={(e) => setSelectedCityIdx(Number(e.target.value))}
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
            >
              {MAJOR_CITIES.map((c, idx) => (
                <option key={`${c.city}_${c.country}`} value={idx}>
                  {c.city}, {c.country}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveCity}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Confirm</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
