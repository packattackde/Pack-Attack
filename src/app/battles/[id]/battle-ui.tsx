'use client';

import { Fragment, type ReactNode } from 'react';
import { motion } from 'framer-motion';

/** Glass panel matching the pack-opening control panel. */
export const BATTLE_PANEL =
  'rounded-2xl bg-[#0a0a2e]/[0.82] backdrop-blur-2xl border border-[rgba(255,46,166,0.18)] shadow-[0_8px_60px_rgba(0,0,0,0.7),0_0_40px_rgba(255,46,166,0.08)]';

export const BATTLE_PANEL_SUBTLE =
  'rounded-xl bg-[#0a0a2e]/70 backdrop-blur-xl border border-[rgba(255,255,255,0.07)]';

export const PLAYER_COLORS = ['#ff2ea6', '#23e6ff', '#ff9e2c', '#8b5cf6'];

/**
 * Fixed page backdrop shared with the pack-opening screen: deep navy base,
 * pink + cyan radial glows, neon grid and (optionally) the blurred box art.
 */
export function BattleBackdrop({ imageUrl }: { imageUrl?: string | null }) {
  return (
    <div className="fixed inset-0 -z-0 pointer-events-none overflow-hidden" aria-hidden>
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 55% 45% at 50% 30%, rgba(255,46,166,0.16), transparent), radial-gradient(ellipse 40% 35% at 85% 85%, rgba(35,230,255,0.09), transparent), radial-gradient(ellipse 35% 30% at 10% 70%, rgba(139,92,246,0.08), transparent), #06061a',
        }}
      />
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt=""
          className="absolute inset-x-0 top-0 h-[70vh] w-full object-cover blur-3xl scale-110 opacity-[0.16]"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#06061a]/40 to-[#06061a]" />
      <div className="absolute inset-0 bg-grid opacity-25" />
    </div>
  );
}

/** Neon "VS" emblem placed between two competitors. */
export function VsBadge({ size = 'md', label = 'VS' }: { size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const dims = {
    sm: 'w-9 h-9 text-[11px]',
    md: 'w-12 h-12 text-sm',
    lg: 'w-16 h-16 text-lg',
  }[size];

  return (
    <motion.div
      initial={{ scale: 0.4, opacity: 0, rotate: -12 }}
      animate={{ scale: 1, opacity: 1, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 260, damping: 16 }}
      className="relative shrink-0 flex items-center justify-center select-none"
    >
      <div className="absolute inset-0 rounded-full bg-[#ff2ea6]/40 blur-xl animate-pulse" />
      <div
        className={`relative ${dims} rounded-full flex items-center justify-center font-black italic tracking-tight text-white border border-white/20 shadow-[0_0_24px_rgba(255,46,166,0.55)]`}
        style={{ background: 'linear-gradient(135deg, #ff2ea6 0%, #8b5cf6 60%, #23e6ff 130%)' }}
      >
        <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">{label}</span>
      </div>
    </motion.div>
  );
}

/**
 * Lays out competitor blocks with a VS badge between each neighbour.
 * Horizontal from `sm` up; stacked (with VS rows) on mobile.
 */
export function VersusRow({
  items,
  vsLabel,
  vsSize = 'md',
  className = '',
}: {
  items: ReactNode[];
  vsLabel: string;
  vsSize?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  return (
    <div className={`flex flex-col sm:flex-row items-center sm:items-stretch justify-center gap-3 sm:gap-4 ${className}`}>
      {items.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <div className="flex items-center justify-center sm:self-center">
              <VsBadge size={vsSize} label={vsLabel} />
            </div>
          )}
          {item}
        </Fragment>
      ))}
    </div>
  );
}

export function PlayerAvatar({
  name,
  color,
  size = 48,
  highlight = false,
}: {
  name: string | null | undefined;
  color: string;
  size?: number;
  highlight?: boolean;
}) {
  return (
    <div
      className="rounded-full flex items-center justify-center font-bold text-white shrink-0"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.38,
        background: `linear-gradient(135deg, ${color}, ${color}55)`,
        boxShadow: highlight ? `0 0 22px ${color}99` : `0 0 0 1px ${color}55`,
      }}
    >
      {name?.[0]?.toUpperCase() || '?'}
    </div>
  );
}
