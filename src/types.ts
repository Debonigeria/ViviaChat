export type NavTab = 'home' | 'discover' | 'live' | 'messages' | 'profile';
export type SubView = 'main' | 'wallet' | 'referrals' | 'notifications' | 'admin' | 'calls';

export type GenderOption = 'Woman' | 'Man' | 'Non-binary' | 'Prefer not to say';
export type OnlineStatus = 'online' | 'away' | 'offline';
export type AdminRoleType = 'super_admin' | 'finance_admin' | 'moderator' | 'support_agent';

export interface PublicProfile {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  gender?: GenderOption;
  age: number;
  country: string;
  city?: string;
  coarseLat?: number;
  coarseLng?: number;
  interests?: string[];
  onlineStatus: OnlineStatus;
  isVerified: boolean;
  isSuspended: boolean;
  isVip: boolean;
  isPromoted?: boolean;
  callRatePerMin?: number;
  followersCount: number;
  followingCount: number;
  giftsReceivedCount: number;
  referralCode: string;
  lastSeenAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateUserInfo {
  uid: string;
  email?: string;
  phone?: string;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  coinBalance: number;
  creatorDiamonds: number;
  creatorEarningsNgn: number;
  referralEarningsCoins?: number;
  referredByCode?: string;
  referralCount?: number;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  lastReceiptSig?: string;
  updatedAt?: unknown;
}

export interface CreatorWallet {
  creatorId: string;
  diamondsBalance: number;
  earningsNgn: number;
  totalGiftsReceived: number;
  lastGiftEventId?: string;
  updatedAt?: unknown;
}

export interface PlatformSettings {
  platformCommissionPct: number;
  diamondToNgnRate: number;
  minWithdrawalNgn: number;
  referralBonusCoins: number;
  referralCommissionPct: number;
  vipMonthlyPriceNgn: number;
  vipMonthlyCoins?: number;
  boostPriceCoins?: number;
  updatedBy?: string;
  updatedAt?: unknown;
}

export type GiftCategory = 'roses' | 'hearts' | 'diamonds' | 'cars' | 'flowers' | 'luxury' | 'animated';

export interface GiftItem {
  id: string;
  name: string;
  category: GiftCategory;
  coinValue: number;
  animationType: 'pulse' | 'float' | 'burst' | 'fireworks';
  iconKey: string;
  isActive: boolean;
  sortOrder?: number;
  updatedAt?: unknown;
}

export interface CoinPackage {
  id: string;
  title: string;
  coins: number;
  bonusCoins: number;
  priceNgn: number;
  priceUsd: number;
  isPopular?: boolean;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  lastMessageText: string;
  lastMessageType: 'text' | 'voice' | 'image' | 'video' | 'sticker' | 'call_log';
  lastMessageAt: unknown;
  unreadFor?: string;
  updatedAt: unknown;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  type: 'text' | 'voice' | 'image' | 'video' | 'sticker' | 'call_log';
  content: string;
  mediaUrl?: string;
  durationSec?: number;
  status: 'sent' | 'delivered' | 'read';
  createdAt: unknown;
}

export interface LiveStream {
  id: string;
  hostId: string;
  hostName: string;
  hostAvatar?: string;
  title: string;
  category: string;
  coverUrl?: string;
  status: 'live' | 'ended';
  viewerCount: number;
  likeCount: number;
  giftCoinsTotal: number;
  coHostIds: string[];
  invitedGuestIds?: string[];
  startedAt: unknown;
  endedAt?: unknown;
  updatedAt: unknown;
}

export interface RoomComment {
  id: string;
  userId: string;
  userName: string;
  text: string;
  isGiftEvent?: boolean;
  createdAt: unknown;
}

export interface AudioRoom {
  id: string;
  hostId: string;
  hostName: string;
  hostAvatar?: string;
  title: string;
  description: string;
  topic: string;
  visibility: 'public' | 'private';
  passcode?: string;
  status: 'live' | 'ended';
  moderatorIds: string[];
  speakerIds: string[];
  listenerCount: number;
  giftCoinsTotal: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CallRecord {
  id: string;
  callerId: string;
  calleeId: string;
  callerName: string;
  calleeName: string;
  callType: 'video' | 'voice';
  status: 'ringing' | 'active' | 'ended' | 'rejected' | 'missed';
  ratePerMinCoins: number;
  durationSec: number;
  coinsCharged: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  type:
    | 'coin_purchase'
    | 'gift_sent'
    | 'gift_received'
    | 'call_charge'
    | 'call_earning'
    | 'referral_bonus'
    | 'vip_subscription'
    | 'profile_boost';
  amountCoins: number;
  amountNgn: number;
  gateway: 'paystack' | 'flutterwave' | 'internal';
  gatewayRef?: string;
  status: 'completed' | 'pending' | 'failed';
  counterpartyId?: string;
  description: string;
  createdAt: unknown;
}

export interface WithdrawalRequest {
  id: string;
  creatorId: string;
  creatorName: string;
  amountDiamonds: number;
  amountNgn: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: 'pending' | 'approved' | 'rejected' | 'paid';
  adminNote?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ReferralRecord {
  id: string;
  referrerId: string;
  referredUserId: string;
  referredName: string;
  codeUsed: string;
  rewardCoins: number;
  status: 'qualified' | 'paid';
  createdAt: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: 'follower' | 'message' | 'call' | 'live' | 'gift' | 'referral' | 'wallet' | 'withdrawal';
  title: string;
  body: string;
  actorId?: string;
  actorName?: string;
  isRead: boolean;
  createdAt: unknown;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  targetUserId: string;
  targetType: 'user' | 'stream' | 'room' | 'message';
  targetId: string;
  reason: string;
  details?: string;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  adminNote?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AdminRoleRecord {
  uid: string;
  email: string;
  role: AdminRoleType;
  createdAt: unknown;
}
