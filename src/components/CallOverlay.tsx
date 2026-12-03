import React, { useEffect, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Coins,
  X,
} from 'lucide-react';
import {
  doc,
  updateDoc,
  addDoc,
  collection,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { realtime } from '../lib/realtime';
import type { CallRecord, PublicProfile } from '../types';

export interface ActiveCallSession {
  callId: string;
  peer: PublicProfile;
  callType: 'video' | 'voice';
  direction: 'outgoing' | 'incoming';
  status: 'ringing' | 'active';
  ratePerMinCoins: number;
}

interface CallOverlayProps {
  session: ActiveCallSession | null;
  currentUser: PublicProfile;
  coinBalance: number;
  onClose: (coinsSpent: number) => void;
}

export function CallOverlay({ session, currentUser, coinBalance, onClose }: CallOverlayProps) {
  const [status, setStatus] = useState<'ringing' | 'active'>(session?.status || 'ringing');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(session?.callType === 'voice');
  const [mediaNotice, setMediaNotice] = useState('');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!session) return;
    setStatus(session.status);
    setElapsedSec(0);
    setCamOff(session.callType === 'voice');
    setMediaNotice('');

    let active = true;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    pc.onicecandidate = (evt) => {
      if (evt.candidate) {
        realtime.send({
          type: 'call:ice',
          targetUid: session.peer.uid,
          callId: session.callId,
          candidate: evt.candidate,
        });
      }
    };

    pc.ontrack = (evt) => {
      if (remoteVideoRef.current && evt.streams[0]) {
        remoteVideoRef.current.srcObject = evt.streams[0];
      }
    };

    async function setupLocalMedia() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: session!.callType === 'video',
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        if (session!.direction === 'outgoing') {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          realtime.send({
            type: 'call:offer',
            targetUid: session!.peer.uid,
            callId: session!.callId,
            sdp: offer,
          });
        }
      } catch {
        setMediaNotice('Camera/microphone unavailable in this browser. Signaling channel remains active.');
      }
    }

    setupLocalMedia();

    const unsubWs = realtime.subscribe(async (evt) => {
      if (evt.callId !== session.callId) return;

      if (evt.type === 'call:accept') {
        setStatus('active');
      } else if (evt.type === 'call:reject' || evt.type === 'call:end') {
        cleanupAndClose(evt.type === 'call:reject' ? 'rejected' : 'ended');
      } else if (evt.type === 'call:offer' && evt.sdp) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(evt.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          realtime.send({
            type: 'call:answer',
            targetUid: session.peer.uid,
            callId: session.callId,
            sdp: answer,
          });
        } catch {
          // Ignore SDP timing issues
        }
      } else if (evt.type === 'call:answer' && evt.sdp) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(evt.sdp as RTCSessionDescriptionInit));
          setStatus('active');
        } catch {
          // Ignore
        }
      } else if (evt.type === 'call:ice' && evt.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(evt.candidate as RTCIceCandidateInit));
        } catch {
          // Ignore
        }
      }
    });

    return () => {
      active = false;
      unsubWs();
      if (timerRef.current) window.clearInterval(timerRef.current);
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      pc.close();
    };
  }, [session?.callId]);

  useEffect(() => {
    if (status === 'active') {
      timerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    }
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [status]);

  async function cleanupAndClose(finalStatus: 'ended' | 'rejected') {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();
    if (!session) return;

    let charged = 0;
    if (session.direction === 'outgoing' && status === 'active' && session.ratePerMinCoins > 0) {
      const mins = Math.max(1, Math.ceil(elapsedSec / 60));
      charged = Math.min(coinBalance, mins * session.ratePerMinCoins);
      if (charged > 0) {
        await updateDoc(doc(db, 'users', currentUser.uid, 'private', 'info'), {
          coinBalance: coinBalance - charged,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await addDoc(collection(db, 'wallet_transactions'), {
          userId: currentUser.uid,
          type: 'call_charge',
          amountCoins: -charged,
          amountNgn: 0,
          gateway: 'internal',
          gatewayRef: session.callId,
          status: 'completed',
          counterpartyId: session.peer.uid,
          description: `${session.callType} call with ${session.peer.displayName} (${Math.ceil(elapsedSec / 60)}m)`,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    }

    await updateDoc(doc(db, 'calls', session.callId), {
      status: finalStatus,
      durationSec: elapsedSec,
      coinsCharged: charged,
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    onClose(charged);
  }

  function handleAcceptIncoming() {
    if (!session) return;
    setStatus('active');
    realtime.send({
      type: 'call:accept',
      targetUid: session.peer.uid,
      callId: session.callId,
    });
    updateDoc(doc(db, 'calls', session.callId), {
      status: 'active',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  function handleRejectIncoming() {
    if (!session) return;
    realtime.send({
      type: 'call:reject',
      targetUid: session.peer.uid,
      callId: session.callId,
    });
    cleanupAndClose('rejected');
  }

  function handleEndCall() {
    if (!session) return;
    realtime.send({
      type: 'call:end',
      targetUid: session.peer.uid,
      callId: session.callId,
    });
    cleanupAndClose('ended');
  }

  function toggleMic() {
    const next = !micMuted;
    setMicMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  function toggleCam() {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  if (!session) return null;

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4 text-white backdrop-blur-md">
      <div className="relative flex h-[85vh] w-full max-w-2xl flex-col justify-between overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-6">
        {/* Remote Video */}
        {session.callType === 'video' && (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="absolute inset-0 h-full w-full object-cover opacity-85"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/85" />

        {/* Header Info */}
        <div className="relative z-10 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-rose-300">
              {session.callType === 'video' ? 'HD Video Call' : 'Voice Call'}
            </p>
            <h3 className="font-display text-xl font-bold">{session.peer.displayName}</h3>
            <p className="font-mono-num text-sm text-slate-300">
              {status === 'ringing'
                ? session.direction === 'incoming'
                  ? 'Incoming call...'
                  : 'Ringing...'
                : `${mins}:${secs}`}
            </p>
          </div>
          {session.ratePerMinCoins > 0 && (
            <div className="flex items-center gap-1.5 rounded-xl bg-black/60 px-3 py-1.5 font-mono-num text-xs text-amber-300">
              <Coins className="h-4 w-4" />
              <span>{session.ratePerMinCoins} coins/min</span>
            </div>
          )}
        </div>

        {/* Center Avatar when voice or waiting */}
        {(session.callType === 'voice' || status === 'ringing') && (
          <div className="relative z-10 flex flex-col items-center justify-center">
            <img
              src={session.peer.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
              alt={session.peer.displayName}
              referrerPolicy="no-referrer"
              className="h-28 w-28 rounded-3xl border-2 border-white/25 object-cover shadow-xl"
            />
            {mediaNotice && (
              <p className="mt-4 max-w-sm text-center text-xs text-slate-300">{mediaNotice}</p>
            )}
          </div>
        )}

        {/* Local Video Preview */}
        {session.callType === 'video' && !camOff && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="absolute bottom-24 right-5 z-10 h-36 w-28 rounded-2xl border border-white/25 bg-black object-cover shadow-lg"
          />
        )}

        {/* Controls */}
        <div className="relative z-10 flex items-center justify-center gap-4">
          {status === 'ringing' && session.direction === 'incoming' ? (
            <>
              <button
                onClick={handleRejectIncoming}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
                aria-label="Reject call"
              >
                <PhoneOff className="h-6 w-6" />
              </button>
              <button
                onClick={handleAcceptIncoming}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                aria-label="Accept call"
              >
                <Phone className="h-6 w-6" />
              </button>
            </>
          ) : (
            <>
              <button
                onClick={toggleMic}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`flex h-12 w-12 items-center justify-center rounded-full ${
                  micMuted ? 'bg-white text-slate-900' : 'bg-slate-800 text-white hover:bg-slate-700'
                }`}
              >
                {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>
              {session.callType === 'video' && (
                <button
                  onClick={toggleCam}
                  aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`flex h-12 w-12 items-center justify-center rounded-full ${
                    camOff ? 'bg-white text-slate-900' : 'bg-slate-800 text-white hover:bg-slate-700'
                  }`}
                >
                  {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>
              )}
              <button
                onClick={handleEndCall}
                aria-label="End call"
                className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
              >
                <PhoneOff className="h-6 w-6" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function CallHistoryModal({
  calls,
  currentUserId,
  onClose,
}: {
  calls: CallRecord[];
  currentUserId: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="max-h-[82vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Call History</h3>
          <button
            onClick={onClose}
            aria-label="Close call history"
            className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {calls.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No voice or video calls recorded yet.
            </p>
          ) : (
            calls.map((c) => {
              const isOutgoing = c.callerId === currentUserId;
              const peerName = isOutgoing ? c.calleeName : c.callerName;
              return (
                <div key={c.id} className="flex items-center justify-between py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
                      {c.callType === 'video' ? (
                        <Video className="h-4 w-4 text-rose-500" />
                      ) : (
                        <Phone className="h-4 w-4 text-sky-500" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-semibold">{peerName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isOutgoing ? 'Outgoing' : 'Incoming'} · {c.status}
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono-num text-xs">
                    <p>{Math.floor(c.durationSec / 60)}m {c.durationSec % 60}s</p>
                    {c.coinsCharged > 0 && (
                      <p className="text-amber-600 dark:text-amber-400">-{c.coinsCharged} coins</p>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
