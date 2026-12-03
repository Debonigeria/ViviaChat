import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { CoinPackage, GiftItem, PlatformSettings } from '../types';

export const DEFAULT_PLATFORM_SETTINGS: Omit<PlatformSettings, 'updatedAt'> = {
  platformCommissionPct: 20,
  diamondToNgnRate: 15,
  minWithdrawalNgn: 5000,
  referralBonusCoins: 50,
  referralCommissionPct: 10,
  vipMonthlyPriceNgn: 4500,
  vipMonthlyCoins: 300,
  boostPriceCoins: 150,
};

export const DEFAULT_GIFT_CATALOG: Array<Omit<GiftItem, 'updatedAt'>> = [
  { id: 'gift_rose', name: 'Velvet Rose', category: 'roses', coinValue: 10, animationType: 'float', iconKey: 'rose', isActive: true, sortOrder: 1 },
  { id: 'gift_heart', name: 'Crimson Heart', category: 'hearts', coinValue: 25, animationType: 'pulse', iconKey: 'heart', isActive: true, sortOrder: 2 },
  { id: 'gift_flowers', name: 'Sunlit Bouquet', category: 'flowers', coinValue: 60, animationType: 'float', iconKey: 'bouquet', isActive: true, sortOrder: 3 },
  { id: 'gift_diamond', name: 'Pure Diamond', category: 'diamonds', coinValue: 200, animationType: 'burst', iconKey: 'diamond', isActive: true, sortOrder: 4 },
  { id: 'gift_car', name: 'Midnight Coupe', category: 'cars', coinValue: 1000, animationType: 'burst', iconKey: 'car', isActive: true, sortOrder: 5 },
  { id: 'gift_crown', name: 'Royal Crown', category: 'luxury', coinValue: 2500, animationType: 'fireworks', iconKey: 'crown', isActive: true, sortOrder: 6 },
  { id: 'gift_yacht', name: 'Lagoon Yacht', category: 'luxury', coinValue: 5000, animationType: 'fireworks', iconKey: 'yacht', isActive: true, sortOrder: 7 },
  { id: 'gift_fireworks', name: 'Aurora Gala', category: 'animated', coinValue: 800, animationType: 'fireworks', iconKey: 'fireworks', isActive: true, sortOrder: 8 },
];

export const DEFAULT_COIN_PACKAGES: Array<Omit<CoinPackage, 'updatedAt'>> = [
  { id: 'pack_starter', title: 'Starter Pack', coins: 100, bonusCoins: 10, priceNgn: 1500, priceUsd: 1, isPopular: false, isActive: true },
  { id: 'pack_popular', title: 'Socialite Pack', coins: 500, bonusCoins: 75, priceNgn: 7000, priceUsd: 5, isPopular: true, isActive: true },
  { id: 'pack_creator', title: 'Patron Bundle', coins: 1500, bonusCoins: 250, priceNgn: 19500, priceUsd: 13, isPopular: false, isActive: true },
  { id: 'pack_royal', title: 'Royal Treasury', coins: 5000, bonusCoins: 1000, priceNgn: 58000, priceUsd: 38, isPopular: false, isActive: true },
];

export const SAMPLE_CREATOR_PROFILES = [
  {
    uid: 'sample_creator_amara',
    username: 'amara.lagos',
    displayName: 'Amara Okafor',
    avatarUrl: '/src/assets/images/vivid_creator_amara_1796291848817.jpg',
    coverUrl: '/src/assets/images/vivid_live_stage_1796291850401.jpg',
    bio: 'Afro-soul vocalist & visual storyteller in Lagos. Hosting acoustic sunset sessions and global language exchanges.',
    gender: 'Woman' as const,
    age: 24,
    country: 'Nigeria',
    city: 'Lagos',
    coarseLat: 6.52,
    coarseLng: 3.37,
    interests: ['Afrobeats', 'Photography', 'Languages', 'Live Music'],
    onlineStatus: 'online' as const,
    isVerified: true,
    isSuspended: false,
    isVip: true,
    isPromoted: true,
    callRatePerMin: 25,
    followersCount: 1480,
    followingCount: 92,
    giftsReceivedCount: 640,
    referralCode: 'VIVID-AMARA1',
  },
  {
    uid: 'sample_creator_kenji',
    username: 'kenji.sound',
    displayName: 'Kenji Takahashi',
    avatarUrl: '/src/assets/images/vivid_creator_kenji_1796291850455.jpg',
    coverUrl: '/src/assets/images/vivid_audio_lounge_1796291850516.jpg',
    bio: 'Tokyo analog beatmaker & midnight vinyl curator. Always down to jam or trade Japanese/English phrases.',
    gender: 'Man' as const,
    age: 27,
    country: 'Japan',
    city: 'Tokyo',
    coarseLat: 35.68,
    coarseLng: 139.76,
    interests: ['Vinyl', 'Beatmaking', 'Coffee', 'Travel'],
    onlineStatus: 'online' as const,
    isVerified: true,
    isSuspended: false,
    isVip: false,
    isPromoted: false,
    callRatePerMin: 20,
    followersCount: 930,
    followingCount: 110,
    giftsReceivedCount: 412,
    referralCode: 'VIVID-KENJI2',
  },
  {
    uid: 'sample_creator_sofia',
    username: 'sofia.rio',
    displayName: 'Sofia Mendes',
    avatarUrl: '/src/assets/images/vivid_creator_sofia_1796291850023.jpg',
    coverUrl: '/src/assets/images/vivid_live_stage_1796291850401.jpg',
    bio: 'Travel photographer from Rio de Janeiro. Exploring coastal cultures, bossa nova, and meeting friends worldwide.',
    gender: 'Woman' as const,
    age: 25,
    country: 'Brazil',
    city: 'Rio de Janeiro',
    coarseLat: -22.9,
    coarseLng: -43.17,
    interests: ['Travel', 'Bossa Nova', 'Hiking', 'Cinema'],
    onlineStatus: 'online' as const,
    isVerified: true,
    isSuspended: false,
    isVip: true,
    isPromoted: true,
    callRatePerMin: 30,
    followersCount: 2150,
    followingCount: 184,
    giftsReceivedCount: 980,
    referralCode: 'VIVID-SOFIA3',
  },
  {
    uid: 'sample_creator_marcus',
    username: 'marcus.ldn',
    displayName: 'Marcus Mensah',
    avatarUrl: '/src/assets/images/vivid_creator_marcus_1796291850367.jpg',
    coverUrl: '/src/assets/images/vivid_audio_lounge_1796291850516.jpg',
    bio: 'London late-night podcast host talking diaspora tech, culture, and creative entrepreneurship.',
    gender: 'Man' as const,
    age: 29,
    country: 'United Kingdom',
    city: 'London',
    coarseLat: 51.5,
    coarseLng: -0.12,
    interests: ['Podcasts', 'Tech', 'Entrepreneurship', 'Jazz'],
    onlineStatus: 'away' as const,
    isVerified: true,
    isSuspended: false,
    isVip: false,
    isPromoted: false,
    callRatePerMin: 15,
    followersCount: 1120,
    followingCount: 74,
    giftsReceivedCount: 515,
    referralCode: 'VIVID-MARCUS4',
  },
];

export async function seedCommunityIfAdmin(): Promise<void> {
  try {
    const settingsRef = doc(db, 'platform_settings', 'config');
    const sampleStreamRef = doc(db, 'live_streams', 'stream_lagos_acoustic');
    const sampleAudioRef = doc(db, 'audio_rooms', 'audio_global_founders');

    const [existingSettings, streamSnap, audioSnap, ...creatorSnaps] = await Promise.all([
      getDoc(settingsRef),
      getDoc(sampleStreamRef),
      getDoc(sampleAudioRef),
      ...SAMPLE_CREATOR_PROFILES.map((c) => getDoc(doc(db, 'users', c.uid))),
    ]);

    const batch = writeBatch(db);

    if (!existingSettings.exists()) {
      batch.set(settingsRef, {
        ...DEFAULT_PLATFORM_SETTINGS,
        updatedBy: 'system_bootstrap',
        updatedAt: serverTimestamp(),
      });
    }

    for (const gift of DEFAULT_GIFT_CATALOG) {
      batch.set(
        doc(db, 'gifts_catalog', gift.id),
        { ...gift, updatedAt: serverTimestamp() },
        { merge: true }
      );
    }

    for (const pack of DEFAULT_COIN_PACKAGES) {
      batch.set(
        doc(db, 'coin_packages', pack.id),
        { ...pack, updatedAt: serverTimestamp() },
        { merge: true }
      );
    }

    SAMPLE_CREATOR_PROFILES.forEach((creator, idx) => {
      if (!creatorSnaps[idx]?.exists()) {
        batch.set(doc(db, 'users', creator.uid), {
          ...creator,
          lastSeenAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'creator_wallets', creator.uid), {
          creatorId: creator.uid,
          diamondsBalance: 2400,
          earningsNgn: 36000,
          totalGiftsReceived: creator.giftsReceivedCount,
          updatedAt: serverTimestamp(),
        });
      }
    });

    if (!streamSnap.exists()) {
      batch.set(sampleStreamRef, {
        hostId: 'sample_creator_amara',
        hostName: 'Amara Okafor',
        hostAvatar: '/src/assets/images/vivid_creator_amara_1796291848817.jpg',
        title: 'Lagos Sunset Acoustic & Q&A',
        category: 'Music & Chill',
        coverUrl: '/src/assets/images/vivid_live_stage_1796291850401.jpg',
        status: 'live',
        viewerCount: 42,
        likeCount: 318,
        giftCoinsTotal: 1450,
        coHostIds: ['sample_creator_amara'],
        invitedGuestIds: [],
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!audioSnap.exists()) {
      batch.set(sampleAudioRef, {
        hostId: 'sample_creator_marcus',
        hostName: 'Marcus Mensah',
        hostAvatar: '/src/assets/images/vivid_creator_marcus_1796291850367.jpg',
        title: 'London x Lagos Midnight Vinyl & Culture Club',
        description: 'Pull up a mic seat! Sharing new Afro-jazz discoveries, travel stories, and creative collabs.',
        topic: 'Culture & Music',
        visibility: 'public',
        status: 'live',
        moderatorIds: ['sample_creator_marcus'],
        speakerIds: ['sample_creator_marcus', 'sample_creator_kenji'],
        listenerCount: 28,
        giftCoinsTotal: 620,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    // Non-admins will skip admin seeding cleanly
    if (String(error).includes('permission-denied') || String(error).includes('Missing or insufficient')) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, 'seed_community');
  }
}

export async function ensureCreatorWallet(creatorId: string): Promise<void> {
  const ref = doc(db, 'creator_wallets', creatorId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        creatorId,
        diamondsBalance: 0,
        earningsNgn: 0,
        totalGiftsReceived: 0,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `creator_wallets/${creatorId}`);
  }
}
