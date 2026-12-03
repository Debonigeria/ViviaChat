import React, { useState, useEffect, useRef } from 'react';
import {
  collection,
  addDoc,
  doc,
  updateDoc,
  onSnapshot,
  query,
  orderBy,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Radio,
  Headphones,
  Plus,
  Heart,
  Share2,
  Gift,
  Users,
  Mic,
  MicOff,
  Lock,
  Globe,
  Shield,
  Send,
  UserPlus,
  X,
  LogOut,
  Eye,
  MapPin,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { realtime } from '../lib/realtime';
import { sendVirtualGift, toggleFollowUser } from '../lib/socialActions';
import { GiftSvg } from './GiftArtwork';
import type {
  AudioRoom,
  GiftItem,
  LiveStream,
  PlatformSettings,
  PublicProfile,
  RoomComment,
} from '../types';

interface LiveStageProps {
  currentUser: PublicProfile;
  users: PublicProfile[];
  usersMap: Map<string, PublicProfile>;
  liveStreams: LiveStream[];
  audioRooms: AudioRoom[];
  giftsCatalog: GiftItem[];
  settings: PlatformSettings;
  coinBalance: number;
  followingUids: Set<string>;
  selectedStream: LiveStream | null;
  selectedAudioRoom: AudioRoom | null;
  onSelectStream: (s: LiveStream | null) => void;
  onSelectAudioRoom: (r: AudioRoom | null) => void;
  onGiftSuccess: (giftName: string, iconKey: string, coinValue: number, newBalance: number) => void;
  onFollowChanged: (targetUid: string, nowFollowing: boolean) => void;
  onOpenWallet: () => void;
  onRequireLocation: (reason: 'discover' | 'golive' | 'nearby') => void;
}

export function LiveStage({
  currentUser,
  users,
  usersMap,
  liveStreams,
  audioRooms,
  giftsCatalog,
  settings,
  coinBalance,
  followingUids,
  selectedStream,
  selectedAudioRoom,
  onSelectStream,
  onSelectAudioRoom,
  onGiftSuccess,
  onFollowChanged,
  onOpenWallet,
  onRequireLocation,
}: LiveStageProps) {
  const [stageTab, setStageTab] = useState<'video' | 'audio'>('video');
  const [showCreateModal, setShowCreateModal] = useState<'video' | 'audio' | null>(null);
  const [pendingCreateMode, setPendingCreateMode] = useState<'video' | 'audio' | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState('Music & Chill');
  const [newVisibility, setNewVisibility] = useState<'public' | 'private'>('public');
  const [newPasscode, setNewPasscode] = useState('');
  const [passcodePromptRoom, setPasscodePromptRoom] = useState<AudioRoom | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  // Active room interaction state
  const [comments, setComments] = useState<RoomComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [liveViewerCount, setLiveViewerCount] = useState(0);
  const [floatingHearts, setFloatingHearts] = useState<number[]>([]);
  const [showGiftTray, setShowGiftTray] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [speakingActive, setSpeakingActive] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const activeStreams = liveStreams.filter((s) => s.status === 'live');
  const activeRooms = audioRooms.filter((r) => r.status === 'live');
  const hasLocation = currentUser.coarseLat !== undefined && currentUser.coarseLng !== undefined;

  useEffect(() => {
    if (hasLocation && pendingCreateMode) {
      setShowCreateModal(pendingCreateMode);
      setPendingCreateMode(null);
    }
  }, [hasLocation, pendingCreateMode]);

  function openGoLiveModal(kind: 'video' | 'audio') {
    if (!hasLocation) {
      setPendingCreateMode(kind);
      onRequireLocation('golive');
      return;
    }
    setShowCreateModal(kind);
  }

  // Attach WebSocket room listener + Firestore comments for active Video Stream
  useEffect(() => {
    if (!selectedStream) return;
    const roomKey = `stream:${selectedStream.id}`;
    setLiveViewerCount(selectedStream.viewerCount || 1);
    realtime.send({ type: 'room:join', roomKey });

    const q = query(
      collection(db, 'live_streams', selectedStream.id, 'comments'),
      orderBy('createdAt', 'asc')
    );
    const unsubComments = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RoomComment, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `live_streams/${selectedStream.id}/comments`)
    );

    const unsubWs = realtime.subscribe((evt) => {
      if (evt.roomKey !== roomKey) return;
      if (evt.type === 'room:viewers' && typeof evt.count === 'number') {
        const nextCount = Math.max(1, evt.count);
        setLiveViewerCount(nextCount);
        if (selectedStream.hostId === currentUser.uid) {
          updateDoc(doc(db, 'live_streams', selectedStream.id), {
            viewerCount: nextCount,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
      if (evt.type === 'room:like') {
        const id = Date.now() + Math.random();
        setFloatingHearts((prev) => [...prev.slice(-10), id]);
      }
    });

    // Activate local camera if host or co-host
    const isBroadcaster =
      selectedStream.hostId === currentUser.uid ||
      selectedStream.coHostIds.includes(currentUser.uid);
    if (isBroadcaster) {
      navigator.mediaDevices
        .getUserMedia({ video: true, audio: true })
        .then((stream) => {
          localStreamRef.current = stream;
          if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        })
        .catch(() => {});
    }

    return () => {
      realtime.send({ type: 'room:leave', roomKey });
      unsubComments();
      unsubWs();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
  }, [selectedStream?.id, selectedStream?.coHostIds.length]);

  // Attach WebSocket + Mic Audio Activity + Firestore messages for active Audio Room
  useEffect(() => {
    if (!selectedAudioRoom) return;
    const roomKey = `audio:${selectedAudioRoom.id}`;
    setLiveViewerCount(selectedAudioRoom.listenerCount || 1);
    realtime.send({ type: 'room:join', roomKey });

    const q = query(
      collection(db, 'audio_rooms', selectedAudioRoom.id, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsubMsgs = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RoomComment, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `audio_rooms/${selectedAudioRoom.id}/messages`)
    );

    const unsubWs = realtime.subscribe((evt) => {
      if (evt.roomKey !== roomKey) return;
      if (evt.type === 'room:viewers' && typeof evt.count === 'number') {
        setLiveViewerCount(Math.max(1, evt.count));
      }
    });

    return () => {
      realtime.send({ type: 'room:leave', roomKey });
      unsubMsgs();
      unsubWs();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setSpeakingActive(false);
    };
  }, [selectedAudioRoom?.id]);

  // Real microphone voice-activity monitor when seated as speaker in an audio room
  const isSeatedSpeaker = Boolean(selectedAudioRoom?.speakerIds.includes(currentUser.uid));
  useEffect(() => {
    if (!isSeatedSpeaker || micMuted) {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setSpeakingActive(false);
      return;
    }

    let raf = 0;
    let ctx: AudioContext | null = null;
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        localStreamRef.current = stream;
        ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const avg = data.reduce((a, b) => a + b, 0) / data.length;
          setSpeakingActive(avg > 18);
          raf = requestAnimationFrame(tick);
        };
        tick();
      })
      .catch(() => {});

    return () => {
      cancelAnimationFrame(raf);
      ctx?.close().catch(() => {});
    };
  }, [isSeatedSpeaker, micMuted]);

  async function handleCreateStage(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !showCreateModal) return;
    setBusy(true);
    setNotice('');
    try {
      if (showCreateModal === 'video') {
        const ref = await addDoc(collection(db, 'live_streams'), {
          hostId: currentUser.uid,
          hostName: currentUser.displayName,
          hostAvatar: currentUser.avatarUrl || '',
          title: newTitle.trim(),
          category: newCategory,
          coverUrl: '/src/assets/images/vivid_live_stage_1796291850401.jpg',
          status: 'live',
          viewerCount: 1,
          likeCount: 0,
          giftCoinsTotal: 0,
          coHostIds: [currentUser.uid],
          invitedGuestIds: [],
          startedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onSelectStream({
          id: ref.id,
          hostId: currentUser.uid,
          hostName: currentUser.displayName,
          hostAvatar: currentUser.avatarUrl,
          title: newTitle.trim(),
          category: newCategory,
          coverUrl: '/src/assets/images/vivid_live_stage_1796291850401.jpg',
          status: 'live',
          viewerCount: 1,
          likeCount: 0,
          giftCoinsTotal: 0,
          coHostIds: [currentUser.uid],
          invitedGuestIds: [],
          startedAt: new Date(),
          updatedAt: new Date(),
        });
      } else {
        const ref = await addDoc(collection(db, 'audio_rooms'), {
          hostId: currentUser.uid,
          hostName: currentUser.displayName,
          hostAvatar: currentUser.avatarUrl || '',
          title: newTitle.trim(),
          description: newDesc.trim() || 'Open live audio discussion on VIVID.',
          topic: newCategory,
          visibility: newVisibility,
          passcode: newVisibility === 'private' ? newPasscode.trim() : '',
          status: 'live',
          moderatorIds: [currentUser.uid],
          speakerIds: [currentUser.uid],
          listenerCount: 1,
          giftCoinsTotal: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onSelectAudioRoom({
          id: ref.id,
          hostId: currentUser.uid,
          hostName: currentUser.displayName,
          hostAvatar: currentUser.avatarUrl,
          title: newTitle.trim(),
          description: newDesc.trim() || 'Open live audio discussion on VIVID.',
          topic: newCategory,
          visibility: newVisibility,
          passcode: newVisibility === 'private' ? newPasscode.trim() : '',
          status: 'live',
          moderatorIds: [currentUser.uid],
          speakerIds: [currentUser.uid],
          listenerCount: 1,
          giftCoinsTotal: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      setShowCreateModal(null);
      setNewTitle('');
      setNewDesc('');
      setNewPasscode('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to start room.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendComment(e: React.FormEvent) {
    e.preventDefault();
    const txt = commentInput.trim();
    if (!txt) return;
    setCommentInput('');
    if (selectedStream) {
      await addDoc(collection(db, 'live_streams', selectedStream.id, 'comments'), {
        userId: currentUser.uid,
        userName: currentUser.displayName,
        text: txt,
        isGiftEvent: false,
        createdAt: serverTimestamp(),
      });
    } else if (selectedAudioRoom) {
      await addDoc(collection(db, 'audio_rooms', selectedAudioRoom.id, 'messages'), {
        userId: currentUser.uid,
        userName: currentUser.displayName,
        text: txt,
        isGiftEvent: false,
        createdAt: serverTimestamp(),
      });
    }
  }

  async function handleLikeStream() {
    if (!selectedStream) return;
    const id = Date.now() + Math.random();
    setFloatingHearts((prev) => [...prev.slice(-10), id]);
    realtime.send({ type: 'room:like', roomKey: `stream:${selectedStream.id}` });
    await updateDoc(doc(db, 'live_streams', selectedStream.id), {
      likeCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  async function handleShareRoom(title: string) {
    const shareUrl = window.location.href;
    if (navigator.share) {
      await navigator.share({ title: `Join ${title} on VIVID`, url: shareUrl }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
      setNotice('Room invite link copied to clipboard.');
    }
  }

  async function handleRoomGift(gift: GiftItem) {
    const recipientId = selectedStream?.hostId || selectedAudioRoom?.hostId;
    const recipientName = selectedStream?.hostName || selectedAudioRoom?.hostName || 'Host';
    const contextType = selectedStream ? 'stream' : 'audio_room';
    const contextId = selectedStream?.id || selectedAudioRoom?.id;
    if (!recipientId || !contextId) return;

    setBusy(true);
    try {
      const res = await sendVirtualGift({
        sender: currentUser,
        senderCoinBalance: coinBalance,
        recipientId,
        recipientName,
        gift,
        settings,
        contextType,
        contextId,
      });
      onGiftSuccess(gift.name, gift.iconKey, gift.coinValue, res.newCoinBalance);
      setShowGiftTray(false);

      const commentCol = selectedStream
        ? collection(db, 'live_streams', selectedStream.id, 'comments')
        : collection(db, 'audio_rooms', selectedAudioRoom!.id, 'messages');
      await addDoc(commentCol, {
        userId: currentUser.uid,
        userName: currentUser.displayName,
        text: `Sent ${gift.name} (${gift.coinValue} coins)`,
        isGiftEvent: true,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to send gift.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEndBroadcast() {
    if (selectedStream && selectedStream.hostId === currentUser.uid) {
      await updateDoc(doc(db, 'live_streams', selectedStream.id), {
        status: 'ended',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (selectedAudioRoom && selectedAudioRoom.hostId === currentUser.uid) {
      await updateDoc(doc(db, 'audio_rooms', selectedAudioRoom.id), {
        status: 'ended',
        updatedAt: serverTimestamp(),
      });
    }
    onSelectStream(null);
    onSelectAudioRoom(null);
  }

  async function handleInviteFriendToStage(friend: PublicProfile) {
    setShowInviteModal(false);
    if (selectedStream) {
      const invited = Array.from(new Set([...(selectedStream.invitedGuestIds || []), friend.uid])).slice(0, 8);
      await updateDoc(doc(db, 'live_streams', selectedStream.id), {
        invitedGuestIds: invited,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        userId: friend.uid,
        type: 'live',
        title: 'Co-Host Stage Invite',
        body: `${currentUser.displayName} invited you to co-host "${selectedStream.title}".`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      setNotice(`Invited ${friend.displayName} as co-host.`);
    } else if (selectedAudioRoom) {
      await addDoc(collection(db, 'notifications'), {
        userId: friend.uid,
        type: 'live',
        title: 'Audio Room Invite',
        body: `${currentUser.displayName} invited you to "${selectedAudioRoom.title}".`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      setNotice(`Invited ${friend.displayName} to this audio room.`);
    }
  }

  // =========================================================================
  // ACTIVE VIDEO STREAM STAGE VIEW
  // =========================================================================
  if (selectedStream) {
    const liveObj = liveStreams.find((s) => s.id === selectedStream.id) || selectedStream;
    const hostProfile = usersMap.get(liveObj.hostId);
    const isHost = liveObj.hostId === currentUser.uid;
    const isInvited = (liveObj.invitedGuestIds || []).includes(currentUser.uid);
    const isCoHost = liveObj.coHostIds.includes(currentUser.uid);
    const isFollowingHost = followingUids.has(liveObj.hostId);

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Video Stage */}
          <div className="relative overflow-hidden rounded-3xl border border-slate-200 bg-slate-950 text-white lg:col-span-8 dark:border-slate-800">
            <div className="relative aspect-[16/10] w-full">
              {isCoHost ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <img
                  src={liveObj.coverUrl || '/src/assets/images/vivid_live_stage_1796291850401.jpg'}
                  alt={liveObj.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/55" />

              {/* Top Stage Header */}
              <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={liveObj.hostAvatar || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                    alt={liveObj.hostName}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-xl object-cover border border-white/30"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{liveObj.hostName}</p>
                    <p className="truncate text-xs text-slate-300">{liveObj.title}</p>
                  </div>
                  {!isHost && hostProfile && (
                    <button
                      onClick={async () => {
                        const next = await toggleFollowUser(currentUser, hostProfile, isFollowingHost);
                        onFollowChanged(hostProfile.uid, next);
                      }}
                      className="ml-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 shrink-0"
                    >
                      {isFollowingHost ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-black/60 px-3 py-1.5 font-mono-num text-xs font-semibold backdrop-blur-sm">
                    <Eye className="h-3.5 w-3.5 text-rose-400" />
                    {liveViewerCount}
                  </span>
                  <button
                    onClick={() => (isHost ? handleEndBroadcast() : onSelectStream(null))}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-white/25"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{isHost ? 'End Live' : 'Leave'}</span>
                  </button>
                </div>
              </div>

              {/* Co-host Strip */}
              {liveObj.coHostIds.length > 1 && (
                <div className="absolute right-4 top-20 flex flex-col gap-2">
                  {liveObj.coHostIds.slice(0, 4).map((cid) => {
                    const p = usersMap.get(cid);
                    return (
                      <div key={cid} className="flex items-center gap-2 rounded-xl bg-black/65 px-2.5 py-1.5 text-xs backdrop-blur-sm">
                        <img
                          src={p?.avatarUrl || '/src/assets/images/vivid_creator_kenji_1796291850455.jpg'}
                          alt={p?.displayName || 'Co-host'}
                          referrerPolicy="no-referrer"
                          className="h-6 w-6 rounded-full object-cover"
                        />
                        <span>{p?.displayName.split(' ')[0] || 'Guest'}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Floating Likes */}
              <div className="pointer-events-none absolute bottom-20 right-6 flex flex-col items-center gap-1">
                {floatingHearts.map((id) => (
                  <Heart key={id} className="h-5 w-5 animate-bounce fill-rose-500 text-rose-500" />
                ))}
              </div>

              {/* Bottom Stage Controls */}
              <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 p-4">
                <div className="flex items-center gap-2 font-mono-num text-xs text-slate-200">
                  <span>{liveObj.likeCount.toLocaleString()} likes</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">{liveObj.giftCoinsTotal.toLocaleString()} gift coins</span>
                </div>

                <div className="flex items-center gap-2">
                  {isHost && (
                    <button
                      onClick={() => setShowInviteModal(true)}
                      className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold backdrop-blur-sm hover:bg-white/25"
                    >
                      <UserPlus className="h-4 w-4" />
                      <span>Invite Guest</span>
                    </button>
                  )}
                  {isInvited && !isCoHost && (
                    <button
                      onClick={async () => {
                        const updated = Array.from(new Set([...liveObj.coHostIds, currentUser.uid])).slice(0, 4);
                        await updateDoc(doc(db, 'live_streams', liveObj.id), {
                          coHostIds: updated,
                          updatedAt: serverTimestamp(),
                        });
                      }}
                      className="min-h-[40px] rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Join as Co-Host
                    </button>
                  )}
                  <button
                    onClick={handleLikeStream}
                    aria-label="Like stream"
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-700"
                  >
                    <Heart className="h-4 w-4" />
                  </button>
                  {!isHost && (
                    <button
                      onClick={() => setShowGiftTray((v) => !v)}
                      className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      <Gift className="h-4 w-4" />
                      <span>Gift</span>
                    </button>
                  )}
                  <button
                    onClick={() => handleShareRoom(liveObj.title)}
                    aria-label="Share stream"
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live Stream Chat & Gift Drawer */}
          <div className="flex h-[460px] flex-col rounded-3xl border border-slate-200 bg-white lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h3 className="font-display text-sm font-bold">Live Chat</h3>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4 text-xs">
              {comments.map((c) => (
                <div
                  key={c.id}
                  className={
                    c.isGiftEvent
                      ? 'rounded-xl bg-amber-50 px-3 py-2 font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'text-slate-700 dark:text-slate-300'
                  }
                >
                  <span className="font-bold text-slate-900 dark:text-white">{c.userName}: </span>
                  <span>{c.text}</span>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendComment} className="flex gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Say something live..."
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
              />
              <button
                type="submit"
                aria-label="Send comment"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-700"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        {notice && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{notice}</p>}

        {showGiftTray && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-semibold">Send Gift to {liveObj.hostName} · Balance: {coinBalance.toLocaleString()} coins</span>
              <button onClick={onOpenWallet} className="font-semibold text-rose-600 hover:underline">Buy Coins</button>
            </div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {giftsCatalog.filter((g) => g.isActive).map((g) => (
                <button
                  key={g.id}
                  disabled={busy}
                  onClick={() => handleRoomGift(g)}
                  className="flex flex-col items-center rounded-xl border border-slate-200 p-2 hover:border-rose-400 dark:border-slate-800"
                >
                  <GiftSvg iconKey={g.iconKey} className="h-8 w-8" />
                  <span className="mt-1 w-full truncate text-[11px] font-medium">{g.name}</span>
                  <span className="font-mono-num text-[10px] text-amber-600 dark:text-amber-400">{g.coinValue}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showInviteModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-base font-bold">Invite Co-Host</h4>
                <button onClick={() => setShowInviteModal(false)}><X className="h-5 w-5" /></button>
              </div>
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                {users.filter((u) => u.uid !== currentUser.uid).map((u) => (
                  <button
                    key={u.uid}
                    onClick={() => handleInviteFriendToStage(u)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-2.5 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <span className="text-xs font-semibold">{u.displayName}</span>
                    <span className="text-xs text-rose-600">Invite</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // ACTIVE AUDIO ROOM STAGE VIEW (8-SEAT MIC STAGE + MODERATORS + CHAT)
  // =========================================================================
  if (selectedAudioRoom) {
    const roomObj = audioRooms.find((r) => r.id === selectedAudioRoom.id) || selectedAudioRoom;
    const isHost = roomObj.hostId === currentUser.uid;
    const isMod = roomObj.moderatorIds.includes(currentUser.uid);
    const onMic = roomObj.speakerIds.includes(currentUser.uid);

    async function takeOrLeaveMic() {
      if (onMic) {
        await updateDoc(doc(db, 'audio_rooms', roomObj.id), {
          speakerIds: roomObj.speakerIds.filter((id) => id !== currentUser.uid),
          updatedAt: serverTimestamp(),
        });
      } else if (roomObj.speakerIds.length < 8) {
        await updateDoc(doc(db, 'audio_rooms', roomObj.id), {
          speakerIds: [...roomObj.speakerIds, currentUser.uid],
          updatedAt: serverTimestamp(),
        });
      }
    }

    async function toggleModerator(targetUid: string) {
      if (!isHost || targetUid === roomObj.hostId) return;
      const nextMods = roomObj.moderatorIds.includes(targetUid)
        ? roomObj.moderatorIds.filter((id) => id !== targetUid)
        : [...roomObj.moderatorIds, targetUid].slice(0, 10);
      await updateDoc(doc(db, 'audio_rooms', roomObj.id), {
        moderatorIds: nextMods,
        updatedAt: serverTimestamp(),
      });
    }

    async function removeSpeaker(targetUid: string) {
      if ((!isHost && !isMod) || targetUid === roomObj.hostId) return;
      await updateDoc(doc(db, 'audio_rooms', roomObj.id), {
        speakerIds: roomObj.speakerIds.filter((id) => id !== targetUid),
        updatedAt: serverTimestamp(),
      });
    }

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 8-Seat Audio Stage */}
          <div className="rounded-3xl border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <Headphones className="h-4 w-4" />
                  <span>{roomObj.topic}</span>
                  <span aria-hidden="true">·</span>
                  <span>{roomObj.visibility === 'private' ? 'Private Room' : 'Public Room'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{liveViewerCount} listening</span>
                </div>
                <h2 className="mt-1 font-display text-xl font-bold">{roomObj.title}</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{roomObj.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowInviteModal(true)}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>Invite</span>
                </button>
                <button
                  onClick={() => (isHost ? handleEndBroadcast() : onSelectAudioRoom(null))}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-rose-600"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{isHost ? 'Close Room' : 'Leave'}</span>
                </button>
              </div>
            </div>

            {/* 8 Designated Microphone Positions */}
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {Array.from({ length: 8 }).map((_, idx) => {
                const speakerUid = roomObj.speakerIds[idx];
                const sp = speakerUid ? usersMap.get(speakerUid) : null;
                const isSelfSeat = speakerUid === currentUser.uid;
                const isSeatMod = speakerUid ? roomObj.moderatorIds.includes(speakerUid) : false;

                return (
                  <div
                    key={idx}
                    className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-800 dark:bg-slate-950"
                  >
                    {speakerUid ? (
                      <>
                        <div
                          className={`relative h-16 w-16 overflow-hidden rounded-2xl border-2 transition-colors ${
                            isSelfSeat && speakingActive
                              ? 'border-emerald-500 ring-4 ring-emerald-500/20'
                              : 'border-amber-400/60'
                          }`}
                        >
                          <img
                            src={
                              sp?.avatarUrl ||
                              (speakerUid === roomObj.hostId
                                ? roomObj.hostAvatar || '/src/assets/images/vivid_creator_marcus_1796291850367.jpg'
                                : '/src/assets/images/vivid_creator_kenji_1796291850455.jpg')
                            }
                            alt={sp?.displayName || 'Speaker'}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <p className="mt-2 w-full truncate text-xs font-bold">
                          {isSelfSeat ? 'You' : sp?.displayName || roomObj.hostName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {speakerUid === roomObj.hostId ? 'Host' : isSeatMod ? 'Moderator' : 'Speaker'}
                        </p>
                        {(isHost || isMod) && speakerUid !== roomObj.hostId && (
                          <div className="mt-2 flex gap-1">
                            {isHost && (
                              <button
                                onClick={() => toggleModerator(speakerUid)}
                                className="rounded-lg bg-slate-200 px-2 py-1 text-[10px] font-semibold dark:bg-slate-800"
                                title="Toggle Moderator"
                              >
                                <Shield className="inline h-3 w-3" />
                              </button>
                            )}
                            <button
                              onClick={() => removeSpeaker(speakerUid)}
                              className="rounded-lg bg-rose-100 px-2 py-1 text-[10px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                            >
                              Mute Seat
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={() => !onMic && takeOrLeaveMic()}
                        className="flex h-full min-h-[104px] w-full flex-col items-center justify-center text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                          <Mic className="h-5 w-5" />
                        </div>
                        <span className="mt-2 text-xs font-medium">Seat {idx + 1}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Bottom Audio Room Controls */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  onClick={takeOrLeaveMic}
                  className={`flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
                    onMic
                      ? 'bg-slate-900 text-white dark:bg-slate-800'
                      : 'bg-rose-600 text-white hover:bg-rose-700'
                  }`}
                >
                  <Mic className="h-4 w-4" />
                  <span>{onMic ? 'Step Down from Mic' : 'Take Open Mic'}</span>
                </button>
                {onMic && (
                  <button
                    onClick={() => setMicMuted((v) => !v)}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold dark:border-slate-700"
                  >
                    {micMuted ? <MicOff className="h-4 w-4 text-rose-500" /> : <Mic className="h-4 w-4 text-emerald-500" />}
                    <span>{micMuted ? 'Muted' : 'Mic Live'}</span>
                  </button>
                )}
              </div>

              {!isHost && (
                <button
                  onClick={() => setShowGiftTray((v) => !v)}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <Gift className="h-4 w-4" />
                  <span>Send Gift</span>
                </button>
              )}
            </div>
          </div>

          {/* Listen & Chat Panel */}
          <div className="flex h-[480px] flex-col rounded-3xl border border-slate-200 bg-white lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h3 className="font-display text-sm font-bold">Room Chat</h3>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4 text-xs">
              {comments.map((c) => (
                <div
                  key={c.id}
                  className={
                    c.isGiftEvent
                      ? 'rounded-xl bg-amber-50 px-3 py-2 font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'text-slate-700 dark:text-slate-300'
                  }
                >
                  <span className="font-bold text-slate-900 dark:text-white">{c.userName}: </span>
                  <span>{c.text}</span>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendComment} className="flex gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Chat while listening..."
                className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-700"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        {notice && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{notice}</p>}

        {showGiftTray && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-semibold">Gift Room Host · Balance: {coinBalance.toLocaleString()} coins</span>
              <button onClick={onOpenWallet} className="font-semibold text-rose-600 hover:underline">Buy Coins</button>
            </div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {giftsCatalog.filter((g) => g.isActive).map((g) => (
                <button
                  key={g.id}
                  disabled={busy}
                  onClick={() => handleRoomGift(g)}
                  className="flex flex-col items-center rounded-xl border border-slate-200 p-2 hover:border-rose-400 dark:border-slate-800"
                >
                  <GiftSvg iconKey={g.iconKey} className="h-8 w-8" />
                  <span className="mt-1 w-full truncate text-[11px] font-medium">{g.name}</span>
                  <span className="font-mono-num text-[10px] text-amber-600 dark:text-amber-400">{g.coinValue}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showInviteModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-base font-bold">Invite Friends to Room</h4>
                <button onClick={() => setShowInviteModal(false)}><X className="h-5 w-5" /></button>
              </div>
              <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                {users.filter((u) => u.uid !== currentUser.uid).map((u) => (
                  <button
                    key={u.uid}
                    onClick={() => handleInviteFriendToStage(u)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-2.5 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                  >
                    <span className="text-xs font-semibold">{u.displayName}</span>
                    <span className="text-xs text-rose-600">Invite</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // LIVE LOBBY (VIDEO BROADCASTS + AUDIO CHAT ROOMS)
  // =========================================================================
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Live Stages &amp; Audio Rooms</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Broadcast live video with co-hosts or open an 8-seat audio lounge.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => openGoLiveModal('video')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
          >
            <Radio className="h-4 w-4" />
            <span>Go Live Video</span>
          </button>
          <button
            onClick={() => openGoLiveModal('audio')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>New Audio Room</span>
          </button>
        </div>
      </div>

      {!hasLocation && (
        <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <MapPin className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>Location must be enabled before broadcasting live video or hosting an audio room.</span>
          </div>
          <button
            type="button"
            onClick={() => onRequireLocation('golive')}
            className="shrink-0 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Enable Location
          </button>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
        <button
          onClick={() => setStageTab('video')}
          className={`min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors ${
            stageTab === 'video'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Live Video ({activeStreams.length})
        </button>
        <button
          onClick={() => setStageTab('audio')}
          className={`min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors ${
            stageTab === 'audio'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Audio Rooms ({activeRooms.length})
        </button>
      </div>

      {notice && <p className="text-xs font-medium text-rose-600">{notice}</p>}

      {stageTab === 'video' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {activeStreams.map((stream) => (
            <button
              key={stream.id}
              onClick={() => onSelectStream(stream)}
              className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 text-left dark:border-slate-800"
            >
              <div className="aspect-[16/10] w-full overflow-hidden">
                <img
                  src={stream.coverUrl || '/src/assets/images/vivid_live_stage_1796291850401.jpg'}
                  alt={stream.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
              <div className="absolute left-3 top-3 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white">
                LIVE
              </div>
              <div className="absolute right-3 top-3 rounded-lg bg-black/60 px-2.5 py-1 font-mono-num text-[11px] text-white backdrop-blur-sm">
                {stream.viewerCount} watching
              </div>
              <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                <p className="text-xs text-slate-200">{stream.hostName} · {stream.category}</p>
                <h3 className="mt-0.5 line-clamp-1 font-display text-base font-bold">{stream.title}</h3>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {activeRooms.map((room) => (
            <button
              key={room.id}
              onClick={() => {
                if (room.visibility === 'private' && room.hostId !== currentUser.uid) {
                  setPasscodePromptRoom(room);
                } else {
                  onSelectAudioRoom(room);
                }
              }}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-rose-400 dark:border-slate-800 dark:bg-slate-900 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
                    {room.visibility === 'private' ? <Lock className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                    {room.topic}
                  </span>
                  <span className="font-mono-num">{room.listenerCount} listening</span>
                </div>
                <h3 className="mt-2 font-display text-lg font-bold">{room.title}</h3>
                <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">{room.description}</p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <span className="font-semibold">Hosted by {room.hostName}</span>
                <span className="inline-flex items-center gap-1 font-mono-num text-slate-500">
                  <Users className="h-3.5 w-3.5" />
                  {room.speakerIds.length}/8 speakers
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Create Stream / Audio Room Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateStage}
            className="w-full max-w-md space-y-4 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">
                {showCreateModal === 'video' ? 'Start Live Video Broadcast' : 'Create Audio Chat Room'}
              </h3>
              <button type="button" onClick={() => setShowCreateModal(null)}><X className="h-5 w-5" /></button>
            </div>
            <div>
              <label className="block text-xs font-medium">Room Title</label>
              <input
                type="text"
                required
                maxLength={120}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={showCreateModal === 'video' ? 'Acoustic Vibes from Lagos...' : 'Late Night Creator Hangout'}
                className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Topic / Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-950"
              >
                <option>Music &amp; Chill</option>
                <option>Culture &amp; Music</option>
                <option>Language Exchange</option>
                <option>Tech &amp; Founders</option>
                <option>Travel Stories</option>
                <option>Gaming</option>
              </select>
            </div>
            {showCreateModal === 'audio' && (
              <>
                <div>
                  <label className="block text-xs font-medium">Description</label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="What are we talking about?"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none dark:border-slate-800 dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium">Visibility</label>
                    <select
                      value={newVisibility}
                      onChange={(e) => setNewVisibility(e.target.value as 'public' | 'private')}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <option value="public">Public</option>
                      <option value="private">Private (Passcode)</option>
                    </select>
                  </div>
                  {newVisibility === 'private' && (
                    <div>
                      <label className="block text-xs font-medium">Passcode</label>
                      <input
                        type="text"
                        required
                        maxLength={16}
                        value={newPasscode}
                        onChange={(e) => setNewPasscode(e.target.value)}
                        placeholder="e.g. 4488"
                        className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-xs dark:border-slate-800 dark:bg-slate-950"
                      />
                    </div>
                  )}
                </div>
              </>
            )}
            <button
              type="submit"
              disabled={busy}
              className="min-h-[48px] w-full rounded-xl bg-rose-600 px-5 text-sm font-semibold text-white hover:bg-rose-700"
            >
              {showCreateModal === 'video' ? 'Start Broadcasting' : 'Launch Audio Room'}
            </button>
          </form>
        </div>
      )}

      {/* Private Room Passcode Modal */}
      {passcodePromptRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (passcodeInput.trim() === (passcodePromptRoom.passcode || '')) {
                const r = passcodePromptRoom;
                setPasscodePromptRoom(null);
                setPasscodeInput('');
                onSelectAudioRoom(r);
              } else {
                setNotice('Incorrect room passcode.');
              }
            }}
            className="w-full max-w-xs space-y-3 rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <h4 className="font-display text-base font-bold">Enter Room Passcode</h4>
            <input
              type="password"
              required
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="Passcode"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono-num text-sm dark:border-slate-800 dark:bg-slate-950"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPasscodePromptRoom(null)}
                className="min-h-[42px] flex-1 rounded-xl border border-slate-200 text-xs font-semibold dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[42px] flex-1 rounded-xl bg-rose-600 text-xs font-semibold text-white"
              >
                Join
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
