import React, { useState, useEffect, useRef } from 'react';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Send,
  Mic,
  Square,
  Image as ImageIcon,
  Smile,
  Video,
  Phone,
  Check,
  CheckCheck,
  ArrowLeft,
  Sticker,
  MessageSquare,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { uploadMediaBlob, uploadMediaFile } from '../lib/api';
import { realtime } from '../lib/realtime';
import { VIVID_STICKERS, GiftSvg } from './GiftArtwork';
import type { ChatMessage, Conversation, PublicProfile } from '../types';

const QUICK_EMOJIS = ['😀', '❤️', '🔥', '🙌', '🎶', '✨', '🌍', '🥳', '👏', '💯', '😍', '🤝'];

interface MessengerViewProps {
  currentUser: PublicProfile;
  usersMap: Map<string, PublicProfile>;
  onlineUids: Set<string>;
  blockedUids: Set<string>;
  selectedConversationId: string | null;
  onSelectConversation: (convId: string | null) => void;
  onStartCall: (target: PublicProfile, type: 'video' | 'voice') => void;
  onSelectUser: (target: PublicProfile) => void;
}

export function MessengerView({
  currentUser,
  usersMap,
  onlineUids,
  blockedUids,
  selectedConversationId,
  onSelectConversation,
  onStartCall,
  onSelectUser,
}: MessengerViewProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [textInput, setTextInput] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [peerTyping, setPeerTyping] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);

  // Listen to user's conversations
  useEffect(() => {
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', currentUser.uid)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
          .filter((c) => {
            const peerId = c.participantIds.find((p) => p !== currentUser.uid);
            return !peerId || !blockedUids.has(peerId);
          })
          .sort((a, b) => {
            const ta = (a.lastMessageAt as { seconds?: number })?.seconds || 0;
            const tb = (b.lastMessageAt as { seconds?: number })?.seconds || 0;
            return tb - ta;
          });
        setConversations(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
    return unsub;
  }, [currentUser.uid, blockedUids]);

  const activeConv = conversations.find((c) => c.id === selectedConversationId) || null;
  const activePeerId = activeConv?.participantIds.find((id) => id !== currentUser.uid) || null;
  const activePeer = activePeerId ? usersMap.get(activePeerId) || null : null;

  // Listen to messages in active conversation
  useEffect(() => {
    if (!selectedConversationId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'conversations', selectedConversationId, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
        setMessages(list);

        // Mark incoming unread messages as read
        list.forEach((m) => {
          if (m.senderId !== currentUser.uid && m.status !== 'read') {
            updateDoc(doc(db, 'conversations', selectedConversationId, 'messages', m.id), {
              status: 'read',
            }).catch(() => {});
            if (activePeerId) {
              realtime.send({
                type: 'chat:read',
                conversationId: selectedConversationId,
                recipientId: activePeerId,
              });
            }
          }
        });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${selectedConversationId}/messages`)
    );
    return unsub;
  }, [selectedConversationId, currentUser.uid, activePeerId]);

  // Listen to real-time WebSocket typing & delivery events
  useEffect(() => {
    return realtime.subscribe((evt) => {
      if (evt.type === 'chat:typing' && evt.conversationId === selectedConversationId && evt.senderId !== currentUser.uid) {
        setPeerTyping(Boolean(evt.isTyping));
      }
      if (
        evt.type === 'chat:delivered' &&
        selectedConversationId &&
        evt.conversationId === selectedConversationId &&
        typeof evt.messageId === 'string'
      ) {
        updateDoc(doc(db, 'conversations', selectedConversationId, 'messages', evt.messageId), {
          status: 'delivered',
        }).catch(() => {});
      }
    });
  }, [selectedConversationId, currentUser.uid]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, peerTyping]);

  async function dispatchMessage(payload: {
    type: ChatMessage['type'];
    content: string;
    mediaUrl?: string;
    durationSec?: number;
  }) {
    if (!selectedConversationId || !activePeerId) return;
    setError('');
    try {
      const msgRef = await addDoc(collection(db, 'conversations', selectedConversationId, 'messages'), {
        senderId: currentUser.uid,
        type: payload.type,
        content: payload.content,
        ...(payload.mediaUrl ? { mediaUrl: payload.mediaUrl } : {}),
        ...(payload.durationSec !== undefined ? { durationSec: payload.durationSec } : {}),
        status: 'sent',
        createdAt: serverTimestamp(),
      });

      const preview =
        payload.type === 'voice'
          ? 'Voice note'
          : payload.type === 'image'
          ? 'Sent a photo'
          : payload.type === 'video'
          ? 'Sent a video'
          : payload.type === 'sticker'
          ? `Sticker: ${payload.content}`
          : payload.content.slice(0, 120);

      await updateDoc(doc(db, 'conversations', selectedConversationId), {
        lastMessageText: preview,
        lastMessageType: payload.type,
        lastMessageAt: serverTimestamp(),
        unreadFor: activePeerId,
        updatedAt: serverTimestamp(),
      });

      realtime.send({
        type: 'chat:message',
        conversationId: selectedConversationId,
        recipientId: activePeerId,
        messageId: msgRef.id,
        message: payload,
      });

      await addDoc(collection(db, 'notifications'), {
        userId: activePeerId,
        type: 'message',
        title: `Message from ${currentUser.displayName}`,
        body: preview,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    }
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setTextInput('');
    setShowEmoji(false);
    setShowStickers(false);
    if (activePeerId && selectedConversationId) {
      realtime.send({
        type: 'chat:typing',
        conversationId: selectedConversationId,
        recipientId: activePeerId,
        isTyping: false,
      });
    }
    await dispatchMessage({ type: 'text', content: trimmed });
  }

  function handleTypingChange(val: string) {
    setTextInput(val);
    if (!selectedConversationId || !activePeerId) return;
    realtime.send({
      type: 'chat:typing',
      conversationId: selectedConversationId,
      recipientId: activePeerId,
      isTyping: val.length > 0,
    });
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      realtime.send({
        type: 'chat:typing',
        conversationId: selectedConversationId,
        recipientId: activePeerId,
        isTyping: false,
      });
    }, 2000);
  }

  async function handleMediaUpload(file: File) {
    setUploading(true);
    setError('');
    try {
      const url = await uploadMediaFile(file);
      const isVideo = file.type.startsWith('video/');
      await dispatchMessage({
        type: isVideo ? 'video' : 'image',
        content: file.name,
        mediaUrl: url,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function toggleVoiceRecord() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      setRecordingSec(0);
      const startTs = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const duration = Math.max(1, Math.round((Date.now() - startTs) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setUploading(true);
        try {
          const url = await uploadMediaBlob(blob, blob.type);
          await dispatchMessage({
            type: 'voice',
            content: 'Voice message',
            mediaUrl: url,
            durationSec: duration,
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Voice note upload failed.');
        } finally {
          setUploading(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is required to record voice messages.');
    }
  }

  return (
    <div className="grid min-h-[70vh] grid-cols-1 overflow-hidden rounded-3xl border border-slate-200 bg-white lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
      {/* Left Conversation List */}
      <aside
        className={`border-slate-200 lg:col-span-4 lg:border-r dark:border-slate-800 ${
          selectedConversationId ? 'hidden lg:block' : 'block'
        }`}
      >
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="font-display text-lg font-bold">Messages</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time private chat, voice notes &amp; media
          </p>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {conversations.length === 0 ? (
            <div className="p-8 text-center">
              <MessageSquare className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-semibold">No conversations yet</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Open any user card on Home or Discover and tap Chat to start messaging.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const peerId = conv.participantIds.find((p) => p !== currentUser.uid) || '';
              const peer = usersMap.get(peerId);
              const isOnline = onlineUids.has(peerId) || peer?.onlineStatus === 'online';
              const isSelected = conv.id === selectedConversationId;
              return (
                <button
                  key={conv.id}
                  onClick={() => onSelectConversation(conv.id)}
                  className={`flex min-h-[68px] w-full items-center gap-3 px-5 py-3 text-left transition-colors ${
                    isSelected
                      ? 'bg-rose-50/70 dark:bg-rose-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="relative h-12 w-12 shrink-0">
                    <img
                      src={peer?.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                      alt={peer?.displayName || 'Member'}
                      referrerPolicy="no-referrer"
                      className="h-full w-full rounded-2xl object-cover"
                    />
                    {isOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-900" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{peer?.displayName || 'VIVID Member'}</span>
                      {conv.unreadFor === currentUser.uid && (
                        <span className="h-2 w-2 rounded-full bg-rose-600" />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {conv.lastMessageText}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Chat Thread */}
      <section
        className={`flex flex-col lg:col-span-8 ${
          selectedConversationId ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {!activeConv || !activePeer ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <MessageSquare className="h-10 w-10 text-slate-300 dark:text-slate-700" />
            <h3 className="mt-3 font-display text-lg font-bold">Select a conversation</h3>
            <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
              Send text, voice notes, photos, videos, or start a live HD call.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => onSelectConversation(null)}
                  aria-label="Back to conversations"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  onClick={() => onSelectUser(activePeer)}
                  className="flex items-center gap-3 text-left min-w-0"
                >
                  <img
                    src={activePeer.avatarUrl || '/src/assets/images/vivid_creator_amara_1796291848817.jpg'}
                    alt={activePeer.displayName}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-xl object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{activePeer.displayName}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {peerTyping
                        ? 'Typing...'
                        : onlineUids.has(activePeer.uid) || activePeer.onlineStatus === 'online'
                        ? 'Online'
                        : activePeer.country}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => onStartCall(activePeer, 'voice')}
                  aria-label="Start voice call"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Phone className="h-4 w-4" />
                </button>
                <button
                  onClick={() => onStartCall(activePeer, 'video')}
                  aria-label="Start video call"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-700"
                >
                  <Video className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Message Feed */}
            <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4 dark:bg-slate-950/60 max-h-[54vh]">
              {messages.map((m) => {
                const isMine = m.senderId === currentUser.uid;
                return (
                  <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm ${
                        isMine
                          ? 'bg-rose-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {m.type === 'image' && m.mediaUrl && (
                        <img
                          src={m.mediaUrl}
                          alt="Shared photo"
                          referrerPolicy="no-referrer"
                          className="mb-1.5 max-h-60 rounded-xl object-cover"
                        />
                      )}
                      {m.type === 'video' && m.mediaUrl && (
                        <video
                          src={m.mediaUrl}
                          controls
                          className="mb-1.5 max-h-60 rounded-xl"
                        />
                      )}
                      {m.type === 'voice' && m.mediaUrl && (
                        <div className="space-y-1">
                          <audio src={m.mediaUrl} controls className="h-9 max-w-[230px]" />
                          <p className="font-mono-num text-[10px] opacity-80">
                            Voice note · {m.durationSec || 1}s
                          </p>
                        </div>
                      )}
                      {m.type === 'sticker' ? (
                        <div className="flex items-center gap-2 py-1">
                          <GiftSvg iconKey={m.mediaUrl || 'rose'} className="h-10 w-10" />
                          <span className="font-semibold">{m.content}</span>
                        </div>
                      ) : (
                        m.type !== 'voice' && <p className="break-words">{m.content}</p>
                      )}

                      {isMine && (
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-80">
                          {m.status === 'read' ? (
                            <CheckCheck className="h-3.5 w-3.5 text-sky-200" />
                          ) : m.status === 'delivered' ? (
                            <CheckCheck className="h-3.5 w-3.5" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {peerTyping && (
                <div className="flex justify-start">
                  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                    {activePeer.displayName.split(' ')[0]} is typing...
                  </div>
                </div>
              )}
              <div ref={endOfMessagesRef} />
            </div>

            {error && (
              <div className="bg-rose-50 px-4 py-2 text-xs text-rose-600 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </div>
            )}

            {/* Emoji & Sticker Drawers */}
            {showEmoji && (
              <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setTextInput((prev) => prev + em)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {showStickers && (
              <div className="grid grid-cols-4 gap-2 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                {VIVID_STICKERS.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setShowStickers(false);
                      dispatchMessage({ type: 'sticker', content: st.text, mediaUrl: st.icon });
                    }}
                    className={`flex flex-col items-center rounded-xl p-2 ${st.bg}`}
                  >
                    <GiftSvg iconKey={st.icon} className="h-8 w-8" />
                    <span className="mt-1 text-[11px] font-semibold">{st.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Input Composer */}
            <form
              onSubmit={handleSendText}
              className="flex items-center gap-1.5 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <label
                aria-label="Attach photo or video"
                className="flex min-h-[42px] min-w-[42px] cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <ImageIcon className="h-5 w-5" />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleMediaUpload(e.target.files[0])}
                />
              </label>

              <button
                type="button"
                aria-label="Emoji picker"
                onClick={() => { setShowEmoji((v) => !v); setShowStickers(false); }}
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Smile className="h-5 w-5" />
              </button>

              <button
                type="button"
                aria-label="Sticker picker"
                onClick={() => { setShowStickers((v) => !v); setShowEmoji(false); }}
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Sticker className="h-5 w-5" />
              </button>

              <input
                type="text"
                value={textInput}
                onChange={(e) => handleTypingChange(e.target.value)}
                placeholder={
                  recording
                    ? `Recording voice (${recordingSec}s)...`
                    : uploading
                    ? 'Uploading media...'
                    : 'Write a message...'
                }
                disabled={recording || uploading}
                className="h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-rose-500 dark:border-slate-800 dark:bg-slate-950"
              />

              <button
                type="button"
                onClick={toggleVoiceRecord}
                aria-label={recording ? 'Stop recording' : 'Record voice message'}
                className={`flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl transition-colors ${
                  recording
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                {recording ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
              </button>

              <button
                type="submit"
                disabled={!textInput.trim() || recording || uploading}
                aria-label="Send message"
                className="flex min-h-[42px] min-w-[44px] items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-40 transition-colors"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
