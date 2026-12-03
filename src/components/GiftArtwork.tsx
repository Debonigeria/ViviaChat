import React from 'react';
import { motion, AnimatePresence } from 'motion/react';

export function GiftSvg({ iconKey, className = 'w-10 h-10' }: { iconKey: string; className?: string }) {
  switch (iconKey) {
    case 'rose':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path d="M32 56V31" stroke="#16A34A" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M32 43C25 43 21 38 22 33C27 33 31 37 32 43Z" fill="#22C55E" />
          <path d="M32 48C39 48 43 43 42 38C37 38 33 42 32 48Z" fill="#15803D" />
          <path d="M32 10C22 10 18 19 21 26C24 31 32 33 32 33C32 33 40 31 43 26C46 19 42 10 32 10Z" fill="#F43F5E" />
          <path d="M25 16C25 12 29 10 32 10C35 10 39 12 39 16C39 20 35 23 32 23C29 23 25 20 25 16Z" fill="#FDA4AF" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path
            d="M32 54C32 54 10 40.5 10 24C10 16.5 15.8 11 22.8 11C27.2 11 30.8 13.4 32 16.5C33.2 13.4 36.8 11 41.2 11C48.2 11 54 16.5 54 24C54 40.5 32 54 32 54Z"
            fill="#E11D48"
          />
          <path d="M20 18C17.5 19.2 16 21.8 16 24.8" stroke="#FFE4E6" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'bouquet':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path d="M22 30L32 56L42 30H22Z" fill="#F59E0B" />
          <circle cx="24" cy="22" r="8" fill="#FB7185" />
          <circle cx="40" cy="22" r="8" fill="#F43F5E" />
          <circle cx="32" cy="16" r="9" fill="#FBBF24" />
          <circle cx="32" cy="26" r="7" fill="#EC4899" />
          <circle cx="32" cy="16" r="3" fill="#FFFBEB" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path d="M18 14H46L56 26L32 54L8 26L18 14Z" fill="#38BDF8" />
          <path d="M18 14H46L39 26H25L18 14Z" fill="#BAE6FD" />
          <path d="M25 26H39L32 54L25 26Z" fill="#0284C7" />
          <path d="M8 26H25L32 54L8 26Z" fill="#0EA5E9" />
        </svg>
      );
    case 'car':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path d="M10 36L16 22H44L54 36V45H10V36Z" fill="#F43F5E" />
          <path d="M20 25H41L47 34H16L20 25Z" fill="#E0F2FE" />
          <circle cx="20" cy="46" r="6" fill="#1E293B" />
          <circle cx="20" cy="46" r="2.5" fill="#CBD5E1" />
          <circle cx="46" cy="46" r="6" fill="#1E293B" />
          <circle cx="46" cy="46" r="2.5" fill="#CBD5E1" />
          <rect x="49" y="37" width="5" height="3" rx="1" fill="#FEF08A" />
        </svg>
      );
    case 'crown':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path d="M10 46L14 20L26 32L32 14L38 32L50 20L54 46H10Z" fill="#F59E0B" />
          <rect x="10" y="46" width="44" height="6" rx="2" fill="#D97706" />
          <circle cx="32" cy="13" r="3.5" fill="#FDE68A" />
          <circle cx="14" cy="19" r="3" fill="#F43F5E" />
          <circle cx="50" cy="19" r="3" fill="#38BDF8" />
        </svg>
      );
    case 'yacht':
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <path d="M8 38H56L48 49H14L8 38Z" fill="#0F172A" />
          <path d="M18 38L24 24H44L50 38H18Z" fill="#F8FAFC" />
          <rect x="26" y="28" width="14" height="5" rx="1" fill="#38BDF8" />
          <path d="M6 53C14 50 22 56 32 53C42 50 50 56 58 53" stroke="#0EA5E9" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 64 64" className={className} fill="none">
          <circle cx="32" cy="32" r="6" fill="#F59E0B" />
          <path d="M32 8V20M32 44V56M8 32H20M44 32H56M15 15L23 23M41 41L49 49M49 15L41 23M23 41L15 49" stroke="#F43F5E" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export const VIVID_STICKERS = [
  { id: 'sticker_wave', label: 'Say Hi', bg: 'bg-rose-500/15 text-rose-600 dark:text-rose-300', icon: 'rose', text: 'Hey there!' },
  { id: 'sticker_love', label: 'Big Love', bg: 'bg-pink-500/15 text-pink-600 dark:text-pink-300', icon: 'heart', text: 'Sending love' },
  { id: 'sticker_fire', label: 'Iconic', bg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', icon: 'crown', text: 'Pure royalty!' },
  { id: 'sticker_gem', label: 'Gem Vibe', bg: 'bg-sky-500/15 text-sky-600 dark:text-sky-300', icon: 'diamond', text: 'Rare energy' },
];

export interface ActiveGiftBurst {
  id: string;
  senderName: string;
  giftName: string;
  iconKey: string;
  coinValue: number;
}

export function GiftCelebrationOverlay({ burst }: { burst: ActiveGiftBurst | null }) {
  return (
    <AnimatePresence>
      {burst && (
        <motion.div
          key={burst.id}
          initial={{ opacity: 0, scale: 0.75, y: 24 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: -20 }}
          transition={{ duration: 0.25 }}
          className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4"
        >
          <div className="flex items-center gap-3 rounded-2xl border border-amber-400/40 bg-slate-950/90 px-4 py-3 text-white shadow-2xl backdrop-blur-md">
            <motion.div
              animate={{ rotate: [0, -8, 8, 0], scale: [1, 1.12, 1] }}
              transition={{ duration: 0.6, repeat: 1 }}
            >
              <GiftSvg iconKey={burst.iconKey} className="h-11 w-11" />
            </motion.div>
            <div>
              <p className="text-xs font-medium text-amber-300">Virtual Gift Sent</p>
              <p className="text-sm font-semibold">
                {burst.senderName} sent {burst.giftName}
              </p>
              <p className="font-mono-num text-xs text-slate-300">{burst.coinValue.toLocaleString()} coins</p>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
