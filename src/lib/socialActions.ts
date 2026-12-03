import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  addDoc,
  collection,
  writeBatch,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { apiRequest } from './api';
import type { GiftItem, PlatformSettings, PublicProfile } from '../types';

export function buildConversationId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

export async function toggleFollowUser(
  currentUser: PublicProfile,
  targetUser: PublicProfile,
  currentlyFollowing: boolean
): Promise<boolean> {
  const followId = `${currentUser.uid}_${targetUser.uid}`;
  const followRef = doc(db, 'follows', followId);
  try {
    const batch = writeBatch(db);
    if (currentlyFollowing) {
      batch.delete(followRef);
      batch.update(doc(db, 'users', currentUser.uid), {
        followingCount: Math.max(0, (currentUser.followingCount || 0) - 1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', targetUser.uid), {
        followersCount: Math.max(0, (targetUser.followersCount || 0) - 1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return false;
    } else {
      batch.set(followRef, {
        followerId: currentUser.uid,
        targetId: targetUser.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', currentUser.uid), {
        followingCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', targetUser.uid), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      // Notify target user
      await addDoc(collection(db, 'notifications'), {
        userId: targetUser.uid,
        type: 'follower',
        title: 'New follower',
        body: `${currentUser.displayName} started following you.`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        isRead: false,
        createdAt: serverTimestamp(),
      });
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function toggleBlockUser(
  blockerId: string,
  blockedId: string,
  currentlyBlocked: boolean
): Promise<boolean> {
  const blockId = `${blockerId}_${blockedId}`;
  const ref = doc(db, 'blocks', blockId);
  try {
    if (currentlyBlocked) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      blockerId,
      blockedId,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `blocks/${blockId}`);
  }
}

export async function submitSafetyReport(params: {
  reporterId: string;
  targetUserId: string;
  targetType: 'user' | 'stream' | 'room' | 'message';
  targetId: string;
  reason: string;
  details: string;
}): Promise<void> {
  try {
    await addDoc(collection(db, 'reports'), {
      ...params,
      status: 'open',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'reports');
  }
}

export async function sendVirtualGift(params: {
  sender: PublicProfile;
  senderCoinBalance: number;
  recipientId: string;
  recipientName: string;
  gift: GiftItem;
  settings: PlatformSettings;
  contextType: 'stream' | 'audio_room' | 'profile' | 'chat';
  contextId: string;
}): Promise<{ newCoinBalance: number; diamondsCredited: number }> {
  const { sender, senderCoinBalance, recipientId, recipientName, gift, settings, contextType, contextId } = params;
  if (sender.uid === recipientId) {
    throw new Error('You cannot send a virtual gift to yourself.');
  }
  if (senderCoinBalance < gift.coinValue) {
    throw new Error(`Insufficient coins. You need ${gift.coinValue} coins to send ${gift.name}.`);
  }

  // Request server-signed receipt
  const { receiptSig } = await apiRequest<{ receiptSig: string }>('/api/wallet/sign-gift', {
    method: 'POST',
    body: { recipientId, giftId: gift.id, coinValue: gift.coinValue },
  });

  const commissionPct = Math.min(80, Math.max(0, settings.platformCommissionPct ?? 20));
  const diamondsCredited = Math.max(1, Math.round(gift.coinValue * ((100 - commissionPct) / 100)));
  const earningsNgn = Math.round(diamondsCredited * (settings.diamondToNgnRate ?? 15));
  const newCoinBalance = senderCoinBalance - gift.coinValue;
  const eventId = `gift_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    // Ensure creator_wallets document exists first
    const cwRef = doc(db, 'creator_wallets', recipientId);
    const cwSnap = await getDoc(cwRef);
    const batch = writeBatch(db);

    // 1. Deduct sender coin balance
    batch.update(doc(db, 'users', sender.uid, 'private', 'info'), {
      coinBalance: newCoinBalance,
      lastReceiptSig: receiptSig,
      updatedAt: serverTimestamp(),
    });

    // 2. Create immutable gift event (required by existsAfter rule on creator_wallets!)
    batch.set(doc(db, 'gift_events', eventId), {
      senderId: sender.uid,
      senderName: sender.displayName,
      recipientId,
      giftId: gift.id,
      giftName: gift.name,
      coinValue: gift.coinValue,
      diamondsCredited,
      contextType,
      contextId,
      receiptSig,
      createdAt: serverTimestamp(),
    });

    // 3. Credit recipient creator wallet atomically
    if (!cwSnap.exists()) {
      batch.set(cwRef, {
        creatorId: recipientId,
        diamondsBalance: diamondsCredited,
        earningsNgn,
        totalGiftsReceived: 1,
        lastGiftEventId: eventId,
        updatedAt: serverTimestamp(),
      });
    } else {
      const curr = cwSnap.data();
      batch.update(cwRef, {
        diamondsBalance: (curr.diamondsBalance || 0) + diamondsCredited,
        earningsNgn: (curr.earningsNgn || 0) + earningsNgn,
        totalGiftsReceived: (curr.totalGiftsReceived || 0) + 1,
        lastGiftEventId: eventId,
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Increment recipient public gift counter
    batch.update(doc(db, 'users', recipientId), {
      giftsReceivedCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    // 5. Log sender wallet transaction
    batch.set(doc(collection(db, 'wallet_transactions')), {
      userId: sender.uid,
      type: 'gift_sent',
      amountCoins: -gift.coinValue,
      amountNgn: 0,
      gateway: 'internal',
      gatewayRef: eventId,
      status: 'completed',
      counterpartyId: recipientId,
      description: `Sent ${gift.name} to ${recipientName}`,
      createdAt: serverTimestamp(),
    });

    // 6. Update context totals if stream or audio room
    if (contextType === 'stream') {
      batch.update(doc(db, 'live_streams', contextId), {
        giftCoinsTotal: increment(gift.coinValue),
        updatedAt: serverTimestamp(),
      });
    } else if (contextType === 'audio_room') {
      batch.update(doc(db, 'audio_rooms', contextId), {
        giftCoinsTotal: increment(gift.coinValue),
        updatedAt: serverTimestamp(),
      });
    }

    // 7. Notify recipient
    batch.set(doc(collection(db, 'notifications')), {
      userId: recipientId,
      type: 'gift',
      title: `Received ${gift.name}`,
      body: `${sender.displayName} sent you ${gift.name} (+${diamondsCredited} Diamonds).`,
      actorId: sender.uid,
      actorName: sender.displayName,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return { newCoinBalance, diamondsCredited };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'gift_events');
  }
}

export async function ensureConversationAndOpen(
  currentUserId: string,
  targetUserId: string
): Promise<string> {
  const convId = buildConversationId(currentUserId, targetUserId);
  const convRef = doc(db, 'conversations', convId);
  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) {
      await setDoc(convRef, {
        participantIds: currentUserId < targetUserId ? [currentUserId, targetUserId] : [targetUserId, currentUserId],
        lastMessageText: 'Say hello on VIVID',
        lastMessageType: 'text',
        lastMessageAt: serverTimestamp(),
        unreadFor: '',
        updatedAt: serverTimestamp(),
      });
    }
    return convId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function updateOnlinePresence(uid: string, status: 'online' | 'away' | 'offline') {
  try {
    await updateDoc(doc(db, 'users', uid), {
      onlineStatus: status,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal presence update
  }
}
