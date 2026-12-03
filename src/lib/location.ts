import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface GeoResult {
  coarseLat: number;
  coarseLng: number;
}

export type GeoPermissionState = 'granted' | 'prompt' | 'denied' | 'unknown';

export class GeolocationAccessError extends Error {
  reason: 'unsupported' | 'iframe_blocked' | 'site_denied' | 'os_or_permission_denied' | 'unavailable' | 'timeout';

  constructor(
    message: string,
    reason: 'unsupported' | 'iframe_blocked' | 'site_denied' | 'os_or_permission_denied' | 'unavailable' | 'timeout'
  ) {
    super(message);
    this.name = 'GeolocationAccessError';
    this.reason = reason;
  }
}

let activeWatchId: number | null = null;
let lastWatchedKey = '';

function roundCoarse(val: number): number {
  return Math.round(val * 100) / 100;
}

function getPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export async function getGeoPermissionState(): Promise<GeoPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return status.state;
  } catch {
    return 'unknown';
  }
}

async function buildDeniedError(): Promise<GeolocationAccessError> {
  if (isEmbeddedIframe()) {
    return new GeolocationAccessError(
      'This preview frame blocked device GPS access. Open the app in a full browser tab to enable Device GPS Location.',
      'iframe_blocked'
    );
  }
  const permState = await getGeoPermissionState();
  if (permState === 'denied') {
    return new GeolocationAccessError(
      'Location permission is blocked in your browser for this site. Tap the shield/lock icon in the address bar -> Permissions -> Location -> Allow, and turn on your phone GPS.',
      'site_denied'
    );
  }
  return new GeolocationAccessError(
    'Unable to access device GPS. Turn on your phone Location/GPS toggle in Quick Settings, ensure your browser app has Location permission in phone Settings, then tap Allow Device GPS Location.',
    'os_or_permission_denied'
  );
}

export async function requestBrowserGeolocation(): Promise<GeoResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new GeolocationAccessError(
      'Device GPS geolocation is not supported by this browser.',
      'unsupported'
    );
  }

  try {
    // Call synchronously on user gesture with high accuracy + maximumAge: 0 to engage device GPS hardware
    const pos = await getPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    });
    return {
      coarseLat: roundCoarse(pos.coords.latitude),
      coarseLng: roundCoarse(pos.coords.longitude),
    };
  } catch (err) {
    const geoErr = err as GeolocationPositionError | undefined;
    if (geoErr && (geoErr.code === 2 || geoErr.code === 3)) {
      try {
        const fallbackPos = await getPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 60000,
        });
        return {
          coarseLat: roundCoarse(fallbackPos.coords.latitude),
          coarseLng: roundCoarse(fallbackPos.coords.longitude),
        };
      } catch (retryErr) {
        const retryGeoErr = retryErr as GeolocationPositionError | undefined;
        if (retryGeoErr?.code === 1) {
          throw await buildDeniedError();
        }
        if (retryGeoErr?.code === 2) {
          throw new GeolocationAccessError(
            'Device GPS signal is unavailable. Turn on your phone Location/GPS switch and try again.',
            'unavailable'
          );
        }
        throw new GeolocationAccessError(
          'Device GPS request timed out. Ensure phone Location/GPS is turned on and try again.',
          'timeout'
        );
      }
    }

    if (geoErr?.code === 1) {
      throw await buildDeniedError();
    }

    throw await buildDeniedError();
  }
}

export function startDeviceGpsWatch(onCoords: (coords: GeoResult) => void): void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return;
  if (activeWatchId !== null) {
    navigator.geolocation.clearWatch(activeWatchId);
    activeWatchId = null;
  }
  activeWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      const next: GeoResult = {
        coarseLat: roundCoarse(pos.coords.latitude),
        coarseLng: roundCoarse(pos.coords.longitude),
      };
      const key = `${next.coarseLat},${next.coarseLng}`;
      if (key !== lastWatchedKey) {
        lastWatchedKey = key;
        onCoords(next);
      }
    },
    () => {
      // Ignore transient background watch errors once foreground GPS succeeded
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 20000,
    }
  );
}

export function stopDeviceGpsWatch(): void {
  if (typeof navigator !== 'undefined' && navigator.geolocation && activeWatchId !== null) {
    navigator.geolocation.clearWatch(activeWatchId);
  }
  activeWatchId = null;
  lastWatchedKey = '';
}

export async function saveUserCoarseLocation(
  uid: string,
  loc: { coarseLat: number; coarseLng: number }
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), {
    coarseLat: loc.coarseLat,
    coarseLng: loc.coarseLng,
    updatedAt: serverTimestamp(),
  });
}
