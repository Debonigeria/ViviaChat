import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface GeoResult {
  coarseLat: number;
  coarseLng: number;
}

function getPosition(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

export async function requestBrowserGeolocation(): Promise<GeoResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Device GPS geolocation is not supported by this browser.');
  }

  try {
    const pos = await getPosition({
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 0,
    });
    return {
      coarseLat: Math.round(pos.coords.latitude * 100) / 100,
      coarseLng: Math.round(pos.coords.longitude * 100) / 100,
    };
  } catch (err) {
    const geoErr = err as GeolocationPositionError | undefined;
    if (geoErr && (geoErr.code === 2 || geoErr.code === 3)) {
      try {
        const fallbackPos = await getPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 300000,
        });
        return {
          coarseLat: Math.round(fallbackPos.coords.latitude * 100) / 100,
          coarseLng: Math.round(fallbackPos.coords.longitude * 100) / 100,
        };
      } catch (retryErr) {
        const retryGeoErr = retryErr as GeolocationPositionError | undefined;
        if (retryGeoErr?.code === 1) {
          throw new Error(
            'Location permission was denied. Enable Location in your browser site settings (tap the shield/lock icon -> Permissions -> Location -> Allow) and turn on device GPS, then try again.'
          );
        }
        if (retryGeoErr?.code === 2) {
          throw new Error(
            'Device GPS is currently unavailable. Ensure device Location/GPS is turned on and try again.'
          );
        }
        throw new Error('Device GPS request timed out. Ensure device GPS is turned on and try again.');
      }
    }

    if (geoErr?.code === 1) {
      throw new Error(
        'Location permission was denied. Enable Location in your browser site settings (tap the shield/lock icon -> Permissions -> Location -> Allow) and turn on device GPS, then try again.'
      );
    }

    throw new Error('Unable to access device GPS location. Turn on device GPS and allow browser location access.');
  }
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
