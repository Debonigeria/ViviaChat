import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  MapPin,
  BadgeCheck,
  Radio,
  Headphones,
  MessageCircle,
  Video,
  Crown,
  Users,
  Compass,
  Navigation,
  Loader2,
} from 'lucide-react';
import { requestBrowserGeolocation, saveUserCoarseLocation, startDeviceGpsWatch } from '../lib/location';
import type { AudioRoom, LiveStream, PublicProfile } from '../types';

const DISCOVERY_CATEGORIES = [
  'All',
  'Nearby',
  'Popular',
  'Music & Chill',
  'Languages',
  'Travel',
  'Tech',
  'Podcasts',
  'Photography',
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

interface HomeAndDiscoverProps {
  mode: 'home' | 'discover';
  currentUser: PublicProfile;
  users: PublicProfile[];
  liveStreams: LiveStream[];
  audioRooms: AudioRoom[];
  onlineUids: Set<string>;
  blockedUids: Set<string>;
  onSelectUser: (user: PublicProfile) => void;
  onMessageUser: (user: PublicProfile) => void;
  onOpenStream: (stream: LiveStream) => void;
  onOpenAudioRoom: (room: AudioRoom) => void;
  onGoLiveTab: () => void;
  onRequireLocation: (reason: 'discover' | 'golive' | 'nearby') => void;
  onLocationEnabled?: (coords: { coarseLat: number; coarseLng: number }) => void;
}

export function HomeAndDiscover({
  mode,
  currentUser,
  users,
  liveStreams,
  audioRooms,
  onlineUids,
  blockedUids,
  onSelectUser,
  onMessageUser,
  onOpenStream,
  onOpenAudioRoom,
  onGoLiveTab,
  onRequireLocation,
  onLocationEnabled,
}: HomeAndDiscoverProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [countryFilter, setCountryFilter] = useState('All Countries');
  const [genderFilter, setGenderFilter] = useState('All');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(
    currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined
      ? { lat: currentUser.coarseLat, lng: currentUser.coarseLng }
      : null
  );
  const [geoStatus, setGeoStatus] = useState('');
  const [geoBusy, setGeoBusy] = useState(false);

  useEffect(() => {
    if (currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined) {
      setGeoCoords({ lat: currentUser.coarseLat, lng: currentUser.coarseLng });
      setGeoStatus((prev) =>
        prev.includes('declined') || prev.includes('Requesting') ? 'Location active.' : prev
      );
    }
  }, [currentUser.coarseLat, currentUser.coarseLng]);

  const visibleUsers = useMemo(() => {
    return users.filter(
      (u) => u.uid !== currentUser.uid && !u.isSuspended && !blockedUids.has(u.uid)
    );
  }, [users, currentUser.uid, blockedUids]);

  const countries = useMemo(() => {
    const set = new Set(visibleUsers.map((u) => u.country).filter(Boolean));
    return ['All Countries', ...Array.from(set).sort()];
  }, [visibleUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = visibleUsers.filter((u) => {
      const isOnline = onlineUids.has(u.uid) || u.onlineStatus === 'online';
      if (onlineOnly && !isOnline) return false;
      if (countryFilter !== 'All Countries' && u.country !== countryFilter) return false;
      if (genderFilter !== 'All' && u.gender !== genderFilter) return false;

      if (q) {
        const hay = `${u.displayName} ${u.username} ${u.country} ${u.city || ''} ${(u.interests || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (category !== 'All' && category !== 'Nearby' && category !== 'Popular') {
        const catLower = category.toLowerCase();
        const matchInterest = (u.interests || []).some((i) => i.toLowerCase().includes(catLower.split(' ')[0]));
        if (!matchInterest && !(u.bio || '').toLowerCase().includes(catLower.split(' ')[0])) {
          return false;
        }
      }
      return true;
    });

    if (category === 'Popular') {
      list = [...list].sort((a, b) => b.followersCount - a.followersCount);
    } else if (category === 'Nearby' && geoCoords) {
      list = [...list].sort((a, b) => {
        const da =
          a.coarseLat !== undefined && a.coarseLng !== undefined
            ? haversineKm(geoCoords.lat, geoCoords.lng, a.coarseLat, a.coarseLng)
            : 99999;
        const db =
          b.coarseLat !== undefined && b.coarseLng !== undefined
            ? haversineKm(geoCoords.lat, geoCoords.lng, b.coarseLat, b.coarseLng)
            : 99999;
        return da - db;
      });
    } else {
      // Recommended sort: promoted / shared interests / online first
      const myInterests = new Set((currentUser.interests || []).map((i) => i.toLowerCase()));
      list = [...list].sort((a, b) => {
        const aScore =
          (a.isPromoted ? 5 : 0) +
          (onlineUids.has(a.uid) || a.onlineStatus === 'online' ? 3 : 0) +
          (a.interests || []).filter((i) => myInterests.has(i.toLowerCase())).length;
        const bScore =
          (b.isPromoted ? 5 : 0) +
          (onlineUids.has(b.uid) || b.onlineStatus === 'online' ? 3 : 0) +
          (b.interests || []).filter((i) => myInterests.has(i.toLowerCase())).length;
        return bScore - aScore;
      });
    }

    return list;
  }, [visibleUsers, searchQuery, category, countryFilter, genderFilter, onlineOnly, onlineUids, geoCoords, currentUser.interests]);

  const activeStreams = useMemo(
    () => liveStreams.filter((s) => s.status === 'live' && !blockedUids.has(s.hostId)),
    [liveStreams, blockedUids]
  );

  const activeAudio = useMemo(
    () => audioRooms.filter((r) => r.status === 'live' && !blockedUids.has(r.hostId)),
    [audioRooms, blockedUids]
  );

  const onlineMembers = useMemo(
    () => visibleUsers.filter((u) => onlineUids.has(u.uid) || u.onlineStatus === 'online'),
    [visibleUsers, onlineUids]
  );

  const popularBroadcasters = useMemo(
    () => [...visibleUsers].sort((a, b) => b.giftsReceivedCount - a.giftsReceivedCount).slice(0, 4),
    [visibleUsers]
  );

  const newMembers = useMemo(
    () => [...visibleUsers].reverse().slice(0, 4),
    [visibleUsers]
  );

  async function requestNearbyPermission(reason: 'discover' | 'nearby' = 'nearby') {
    setGeoBusy(true);
    setGeoStatus('Activating device GPS...');
    try {
      const coords = await requestBrowserGeolocation();
      setGeoCoords({ lat: coords.coarseLat, lng: coords.coarseLng });
      setCategory('Nearby');
      setGeoStatus('Device GPS active. Showing creators closest to your region.');
      startDeviceGpsWatch((updated) => {
        setGeoCoords({ lat: updated.coarseLat, lng: updated.coarseLng });
        saveUserCoarseLocation(currentUser.uid, updated).catch(() => {});
      });
      onLocationEnabled?.(coords);
      await Promise.race([
        saveUserCoarseLocation(currentUser.uid, coords).catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
      ]);
    } catch {
      setGeoStatus('');
      onRequireLocation(reason);
    } finally {
      setGeoBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Search & Category Header */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl text-balance">
              {mode === 'home' ? 'Discover live voices & friends' : 'Global Member Directory'}
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === 'home'
                ? 'Connect across borders in real-time audio lounges, video broadcasts, and private chat.'
                : 'Filter by country, interests, online presence, or nearby proximity.'}
            </p>
          </div>
          <button
            type="button"
            disabled={geoBusy}
            onClick={() => (geoCoords ? onRequireLocation(mode === 'discover' ? 'discover' : 'nearby') : requestNearbyPermission(mode === 'discover' ? 'discover' : 'nearby'))}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
              geoCoords
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
            }`}
          >
            {geoBusy ? (
              <Loader2 className="h-4 w-4 animate-spin text-rose-500" />
            ) : (
              <Navigation
                className={`h-4 w-4 ${
                  geoCoords
                    ? 'fill-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-500'
                }`}
              />
            )}
            <span>
              {geoBusy
                ? 'Activating GPS...'
                : geoCoords
                ? `Location Active${currentUser.city ? ` (${currentUser.city})` : ''}`
                : 'Enable Location'}
            </span>
          </button>
        </div>

        {geoStatus && (
          <p className="text-xs text-slate-500 dark:text-slate-400">{geoStatus}</p>
        )}

        {mode === 'discover' && !geoCoords && (
          <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-rose-200 bg-rose-50/70 p-6 sm:flex-row sm:items-center dark:border-rose-900/60 dark:bg-rose-950/30">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-600 text-white">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Enable Location to Discover People
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  VIVID requires location access before unlocking Discover &amp; distance matching. Only coarse ~1 km coordinates are stored.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={geoBusy}
              onClick={() => requestNearbyPermission('discover')}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl bg-rose-600 px-5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <Navigation className="h-4 w-4" />
              <span>Enable Location Now</span>
            </button>
          </div>
        )}

        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, countries, languages, or topics..."
              className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-900"
            />
          </div>

          {mode === 'discover' && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
              >
                {countries.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
              >
                <option value="All">All Genders</option>
                <option value="Woman">Woman</option>
                <option value="Man">Man</option>
                <option value="Non-binary">Non-binary</option>
              </select>
              <button
                onClick={() => setOnlineOnly((v) => !v)}
                className={`min-h-[44px] rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                  onlineOnly
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                Online Now
              </button>
            </div>
          )}
        </div>

        {/* Category Interactive Filter Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {DISCOVERY_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => {
                if (cat === 'Nearby' && !geoCoords) {
                  requestNearbyPermission();
                } else {
                  setCategory(cat);
                }
              }}
              className={`min-h-[40px] shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                category === cat
                  ? 'bg-slate-900 text-white dark:bg-rose-600'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* HOME-ONLY: Trending Live Video & Audio Rooms + Online Now Strip */}
      {mode === 'home' && (
        <>
          {/* People Currently Online Strip */}
          {onlineMembers.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold">Currently Online</h2>
                <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                  {onlineMembers.length} active
                </span>
              </div>
              <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
                {onlineMembers.map((u) => (
                  <button
                    key={u.uid}
                    onClick={() => onSelectUser(u)}
                    className="group flex w-20 shrink-0 flex-col items-center text-center"
                  >
                    <div className="relative h-16 w-16 overflow-hidden rounded-2xl border-2 border-emerald-500 p-0.5 transition-transform group-hover:scale-105">
                      <img
                        src={u.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                        alt={u.displayName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full rounded-[12px] object-cover"
                      />
                    </div>
                    <span className="mt-1.5 w-full truncate text-xs font-semibold">{u.displayName.split(' ')[0]}</span>
                    <span className="w-full truncate text-[11px] text-slate-500 dark:text-slate-400">{u.country}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Trending Live Rooms (Video + Audio) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Trending Live Rooms</h2>
              <button
                onClick={onGoLiveTab}
                className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400"
              >
                Explore all rooms
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeStreams.slice(0, 2).map((stream) => (
                <button
                  key={stream.id}
                  onClick={() => onOpenStream(stream)}
                  className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 text-left dark:border-slate-800"
                >
                  <div className="aspect-[16/9] w-full overflow-hidden">
                    <img
                      src={stream.coverUrl || '/src/assets/images/vivid_live_stage_1796291850401.jpg'}
                      alt={stream.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                  <div className="absolute left-4 top-4 flex items-center gap-2 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white">
                    <Radio className="h-3.5 w-3.5" />
                    <span>LIVE VIDEO</span>
                  </div>
                  <div className="absolute right-4 top-4 rounded-lg bg-black/60 px-2.5 py-1 font-mono-num text-xs font-medium text-white backdrop-blur-sm">
                    {stream.viewerCount} watching
                  </div>
                  <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                    <p className="text-xs text-slate-200">
                      {stream.hostName} · {stream.category}
                    </p>
                    <h3 className="mt-0.5 line-clamp-1 font-display text-base font-bold">
                      {stream.title}
                    </h3>
                  </div>
                </button>
              ))}

              {activeAudio.slice(0, 2).map((room) => (
                <button
                  key={room.id}
                  onClick={() => onOpenAudioRoom(room)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-rose-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-rose-800 transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                        <Headphones className="h-3.5 w-3.5" />
                        Audio Salon · {room.topic}
                      </span>
                      <span className="font-mono-num">{room.listenerCount} listening</span>
                    </div>
                    <h3 className="mt-2 font-display text-base font-bold text-slate-900 dark:text-white">
                      {room.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                      {room.description}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <img
                        src={room.hostAvatar || '/src/assets/images/vivid_creator_marcus_1796291850367.jpg'}
                        alt={room.hostName}
                        referrerPolicy="no-referrer"
                        className="h-6 w-6 rounded-full object-cover"
                      />
                      <span className="font-medium">{room.hostName}</span>
                    </div>
                    <span className="font-mono-num text-slate-500 dark:text-slate-400">
                      {room.speakerIds.length}/8 mic seats
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Recommended / Filtered People Grid */}
      {!(mode === 'discover' && !geoCoords) && (
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">
            {category === 'Nearby'
              ? 'People Nearby'
              : mode === 'home'
              ? 'Recommended People'
              : 'All Members'}
          </h2>
          <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
            {filteredUsers.length} profiles
          </span>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
            <Compass className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold">No matching profiles found</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try clearing your search or selecting All categories.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredUsers.map((person) => {
              const isOnline = onlineUids.has(person.uid) || person.onlineStatus === 'online';
              const distKm =
                geoCoords && person.coarseLat !== undefined && person.coarseLng !== undefined
                  ? haversineKm(geoCoords.lat, geoCoords.lng, person.coarseLat, person.coarseLng)
                  : null;
              return (
                <div
                  key={person.uid}
                  className="group overflow-hidden rounded-2xl border border-slate-200 bg-white transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <button
                    onClick={() => onSelectUser(person)}
                    className="relative block aspect-[3/4] w-full overflow-hidden bg-slate-200 text-left dark:bg-slate-800"
                  >
                    <img
                      src={person.avatarUrl || '/src/assets/images/vivid_creator_sofia_1796291850023.jpg'}
                      alt={person.displayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate font-display text-base font-bold">
                          {person.displayName}
                        </h3>
                        {person.isVerified && <BadgeCheck className="h-4 w-4 shrink-0 text-sky-400" />}
                        {person.isVip && <Crown className="h-4 w-4 shrink-0 text-amber-400" />}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-200">
                        {person.age} · {person.city ? `${person.city}, ` : ''}{person.country}
                        {distKm !== null ? ` · ${distKm} km` : ''}
                      </p>
                      <p className="mt-1 line-clamp-1 text-[11px] text-slate-300">
                        {isOnline ? 'Online now' : 'Recently active'}
                        {person.interests && person.interests.length > 0
                          ? ` · ${person.interests.slice(0, 2).join(' / ')}`
                          : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center justify-between gap-2 p-3">
                    <button
                      onClick={() => onSelectUser(person)}
                      className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                    >
                      Profile
                    </button>
                    <button
                      onClick={() => onMessageUser(person)}
                      aria-label={`Message ${person.displayName}`}
                      className="flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* HOME-ONLY: Popular Broadcasters & New Members */}
      {mode === 'home' && popularBroadcasters.length > 0 && (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Popular Broadcasters</h2>
              <Video className="h-4 w-4 text-rose-500" />
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {popularBroadcasters.map((b) => (
                <button
                  key={b.uid}
                  onClick={() => onSelectUser(b)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 py-2.5 text-left hover:opacity-85"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={b.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                      alt={b.displayName}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <p className="truncate text-sm font-semibold">{b.displayName}</p>
                        {b.isVerified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" />}
                      </div>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {b.country} · {b.followersCount.toLocaleString()} followers
                      </p>
                    </div>
                  </div>
                  <span className="font-mono-num text-xs font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                    {b.giftsReceivedCount} gifts
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">New Members</h2>
              <Users className="h-4 w-4 text-sky-500" />
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {newMembers.map((m) => (
                <button
                  key={m.uid}
                  onClick={() => onSelectUser(m)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 py-2.5 text-left hover:opacity-85"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={m.avatarUrl || '/src/assets/images/vivid_creator_kenji_1796291850455.jpg'}
                      alt={m.displayName}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-xl object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{m.displayName}</p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        <MapPin className="mr-1 inline h-3 w-3" />
                        {m.country} · {(m.interests || []).slice(0, 2).join(' · ')}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                    Say Hi
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
