import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface CityPreset {
  city: string;
  country: string;
  lat: number;
  lng: number;
}

export const MAJOR_CITIES: CityPreset[] = [
  { city: 'Lagos', country: 'Nigeria', lat: 6.52, lng: 3.38 },
  { city: 'Abuja', country: 'Nigeria', lat: 9.06, lng: 7.49 },
  { city: 'Port Harcourt', country: 'Nigeria', lat: 4.82, lng: 7.05 },
  { city: 'Ibadan', country: 'Nigeria', lat: 7.38, lng: 3.95 },
  { city: 'Accra', country: 'Ghana', lat: 5.6, lng: -0.19 },
  { city: 'Nairobi', country: 'Kenya', lat: -1.29, lng: 36.82 },
  { city: 'Johannesburg', country: 'South Africa', lat: -26.2, lng: 28.05 },
  { city: 'London', country: 'United Kingdom', lat: 51.51, lng: -0.13 },
  { city: 'New York', country: 'United States', lat: 40.71, lng: -74.01 },
  { city: 'Atlanta', country: 'United States', lat: 33.75, lng: -84.39 },
  { city: 'Toronto', country: 'Canada', lat: 43.65, lng: -79.38 },
  { city: 'Paris', country: 'France', lat: 48.86, lng: 2.35 },
  { city: 'Berlin', country: 'Germany', lat: 52.52, lng: 13.4 },
  { city: 'Dubai', country: 'UAE', lat: 25.2, lng: 55.27 },
  { city: 'Tokyo', country: 'Japan', lat: 35.68, lng: 139.77 },
  { city: 'Rio de Janeiro', country: 'Brazil', lat: -22.91, lng: -43.17 },
];

export interface GeoResult {
  coarseLat: number;
  coarseLng: number;
  city?: string;
  country?: string;
}

export function requestBrowserGeolocation(): Promise<GeoResult> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          coarseLat: Math.round(pos.coords.latitude * 100) / 100,
          coarseLng: Math.round(pos.coords.longitude * 100) / 100,
        });
      },
      (err) => {
        if (err.code === 1) {
          reject(
            new Error(
              'Browser or preview frame blocked GPS location permission. Use "Detect Region" or pick your city below.'
            )
          );
        } else if (err.code === 2) {
          reject(
            new Error(
              'Device GPS position is currently unavailable. Use "Detect Region" or pick your city below.'
            )
          );
        } else {
          reject(
            new Error(
              'Location request timed out. Use "Detect Region" or pick your city below.'
            )
          );
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 8000,
        maximumAge: 300000,
      }
    );
  });
}

export async function saveUserCoarseLocation(
  uid: string,
  loc: { coarseLat: number; coarseLng: number; city?: string; country?: string }
): Promise<void> {
  const payload: Record<string, unknown> = {
    coarseLat: loc.coarseLat,
    coarseLng: loc.coarseLng,
    updatedAt: serverTimestamp(),
  };
  if (loc.city) payload.city = loc.city;
  if (loc.country) payload.country = loc.country;
  await updateDoc(doc(db, 'users', uid), payload);
}
