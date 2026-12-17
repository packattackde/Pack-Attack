'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Swords, Coins, Users, Clock, Play, Check, Shield, Trophy, Sparkles, Crown, Star, Zap, Plus } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { AddBotsControl } from '../components/AddBotsControl';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslations } from 'next-intl';
import { CardTransferAnimation } from './CardTransferAnimation';
import { BattleBackdrop, BATTLE_PANEL, BATTLE_PANEL_SUBTLE, PLAYER_COLORS, PlayerAvatar, VersusRow } from './battle-ui';

type Participant = {
  id: string;
  userId: string;
  isReady: boolean;
  totalValue: number;
  user: { id: string; name: string | null; email: string; isBot?: boolean };
};

type BattlePull = {
  id: string;
  roundNumber: number;
  coinValue: number;
  itemName: string | null;
  itemImage: string | null;
  itemRarity: string | null;
  transferredToUserId: string | null;
  participantId: string;
  participant: { id: string; userId: string; user: any };
};

type RoundBox = {
  roundNumber: number;
  boxId: string;
  box: { id: string; name: string; imageUrl: string; price: number };
};

type Battle = {
  id: string;
  creatorId: string;
  status: string;
  rounds: number;
  battleMode: string;
  winCondition: string;
  maxParticipants: number;
  entryFee: number;
  lobbyExpiresAt: string | null;
  autoStartAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  winnerId: string | null;
  creator: { id: string; name: string | null; email: string };
  box: any;
  roundBoxes?: RoundBox[];
  participants: Participant[];
  winner: { id: string; name: string | null; email: string } | null;
  pulls: BattlePull[];
};

function getRarityColor(rarity: string | null): string {
  if (!rarity) return 'border-[rgba(255,255,255,0.08)]';
  const r = rarity.toLowerCase();
  if (r.includes('legend') || r.includes('mythic') || r.includes('secret') || r.includes('hyper'))
    return 'border-amber-400/60 shadow-[0_0_12px_rgba(251,191,36,0.25)]';
  if (r.includes('epic') || r.includes('ultra'))
    return 'border-purple-400/50 shadow-[0_0_8px_rgba(192,132,252,0.2)]';
  if (r.includes('rare') || r.includes('holo'))
    return 'border-blue-400/40';
  if (r.includes('uncommon'))
    return 'border-[#ff2ea6]/30';
  return 'border-[rgba(255,255,255,0.08)]';
}

function formatTimer(ms: number): string {
  if (ms <= 0) return '0:00';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Card-reveal timing constants (ms).
 *
 * These control how quickly the slot-machine round animation unfolds.
 * Tuned to give players time to actually enjoy each card before the next
 * reveal happens. Bump these up for more dramatic pacing, down for snappier.
 */
const REVEAL_TIMING = {
  /** Pause before the very first round starts spinning. */
  initialDelay: 1200,
  /** Spin duration before the first card starts locking in a round. */
  spinBeforeLock: 2200,
  /** Lock delay for a normal card (coin value <= 50). */
  lockDelayLow: 1500,
  /** Lock delay for a high-value card (coin value > 50) — longer "near-miss" drama. */
  lockDelayHigh: 2800,
  /** Gap between each player's card being locked in a round. */
  betweenPlayers: 700,
  /** Admire pause AFTER all cards in a round are revealed — the main enjoyment window. */
  admireRound: 4000,
  /** Gap between one round finishing admire and the next round spinning up. */
  betweenRounds: 1000,
  /** Pause after the final round before switching to "battle complete" state. */
  postFinalRound: 700,
  /** Pause after battle-complete state before showing the winner reveal banner. */
  preWinnerReveal: 1200,
} as const;

export function BattleDrawClient({
  battle: initialBattle,
  currentUserId,
  isAdmin,
  canAddBattleBots,
}: {
  battle: Battle;
  currentUserId: string | null;
  isAdmin: boolean;
  canAddBattleBots: boolean;
}) {
  const router = useRouter();
  const { addToast } = useToast();
  const t = useTranslations('battles');
  const [battle, setBattle] = useState<Battle>(initialBattle);
  const [joining, setJoining] = useState(false);
  const [readyLoading, setReadyLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [lobbyMs, setLobbyMs] = useState(0);
  const [autoStartMs, setAutoStartMs] = useState(0);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentRevealRound, setCurrentRevealRound] = useState(0);
  const [revealedRounds, setRevealedRounds] = useState<Set<number>>(new Set());
  const [battleComplete, setBattleComplete] = useState(false);
  const [showWinnerReveal, setShowWinnerReveal] = useState(false);
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const animationPlayedRef = useRef(false);

  // Slot machine state
  const [slotPhase, setSlotPhase] = useState<'idle' | 'spinning' | 'locking' | 'done'>('idle');
  const [lockedSlots, setLockedSlots] = useState<Set<string>>(new Set());
  const [spinOffset, setSpinOffset] = useState(0);
  const spinRef = useRef<number>(0);
  const spinAnimRef = useRef<number | null>(null);

  const isCreator = currentUserId === battle.creatorId;
  const isParticipant = battle.participants.some(p => p.userId === currentUserId);
  const isFull = battle.participants.length >= battle.maxParticipants;
  const myParticipant = battle.participants.find(p => p.userId === currentUserId);
  const allReady = isFull && battle.participants.every(p => p.isReady);
  const readyCount = battle.participants.filter(p => p.isReady).length;

  const canJoin = battle.status === 'OPEN' && !isParticipant && !isFull && currentUserId && currentUserId !== battle.creatorId;
  const canReady = (battle.status === 'FULL' || battle.status === 'READY') && isParticipant && !myParticipant?.isReady;
  const canStart = (battle.status === 'FULL' || battle.status === 'READY') && (isCreator || isAdmin) && allReady;

  const isLobbyPhase = ['OPEN', 'FULL', 'READY'].includes(battle.status);

  // Polling
  useEffect(() => {
    if (['FINISHED_WIN', 'FINISHED_DRAW', 'CANCELLED'].includes(battle.status)) return;
    const poll = async () => {
      try {
        const res = await fetch(`/api/battles/${battle.id}/status`);
        const data = await res.json();
        if (data.success && data.battle) {
          setBattle(data.battle);
          if (['FINISHED_WIN', 'FINISHED_DRAW'].includes(data.battle.status) && !animationPlayedRef.current) {
            animationPlayedRef.current = true;
            runRevealAnimation(data.battle);
          }
          if (data.battle.status === 'CANCELLED') {
            addToast({ title: t('lobby.storniert'), description: t('lobby.storniertDesc') });
          }
        }
      } catch {}
    };
    pollingRef.current = setInterval(poll, 3000);
    return () => { if (pollingRef.current) clearInterval(pollingRef.current); };
  }, [battle.id, battle.status]);

  // Lobby timer
  useEffect(() => {
    if (battle.status !== 'OPEN' || !battle.lobbyExpiresAt) return;
    const tick = () => setLobbyMs(Math.max(0, new Date(battle.lobbyExpiresAt!).getTime() - Date.now()));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [battle.status, battle.lobbyExpiresAt]);

  // Auto-start timer
  useEffect(() => {
    if (!['FULL', 'READY'].includes(battle.status) || !battle.autoStartAt) return;
    const tick = () => {
      const remaining = new Date(battle.autoStartAt!).getTime() - Date.now();
      setAutoStartMs(Math.max(0, remaining));
      if (remaining <= 0) {
        fetch(`/api/battles/${battle.id}/auto-start`, { method: 'POST' }).catch(() => {});
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [battle.status, battle.autoStartAt, battle.id]);

  // Spin animation loop
  useEffect(() => {
    if (slotPhase !== 'spinning' && slotPhase !== 'locking') return;
    let running = true;
    const animate = () => {
      if (!running) return;
      spinRef.current += 12;
      setSpinOffset(spinRef.current);
      spinAnimRef.current = requestAnimationFrame(animate);
    };
    spinAnimRef.current = requestAnimationFrame(animate);
    return () => {
      running = false;
      if (spinAnimRef.current) cancelAnimationFrame(spinAnimRef.current);
    };
  }, [slotPhase]);

  const runRevealAnimation = useCallback((b: Battle) => {
    if (!b.pulls || b.pulls.length === 0) {
      setBattleComplete(true);
      setShowWinnerReveal(true);
      return;
    }
    setIsDrawing(true);
    const maxRound = Math.max(...b.pulls.map(p => p.roundNumber));
    let round = 1;

    const revealRoundSlotMachine = () => {
      setCurrentRevealRound(round);
      setLockedSlots(new Set());
      setSlotPhase('spinning');
      spinRef.current = 0;

      const roundPulls = (b.pulls || []).filter(p => p.roundNumber === round);
      const participants = b.participants;

      // Lock each player's slot one by one with staggered timing
      let lockIdx = 0;
      const lockNext = () => {
        if (lockIdx >= participants.length) {
          setSlotPhase('done');
          setRevealedRounds(prev => new Set([...prev, round]));

          // Admire pause — gives players time to enjoy the cards they rolled
          setTimeout(() => {
            round++;
            if (round <= maxRound) {
              setTimeout(revealRoundSlotMachine, REVEAL_TIMING.betweenRounds);
            } else {
              setTimeout(() => {
                setIsDrawing(false);
                setSlotPhase('idle');
                setBattleComplete(true);
                setTimeout(() => setShowWinnerReveal(true), REVEAL_TIMING.preWinnerReveal);
              }, REVEAL_TIMING.postFinalRound);
            }
          }, REVEAL_TIMING.admireRound);
          return;
        }

        setSlotPhase('locking');
        const pid = participants[lockIdx].id;
        const pull = roundPulls.find(p => p.participantId === pid);
        const isHighValue = pull && pull.coinValue > 50;

        // High-value cards get a longer "near miss" slowdown
        const lockDelay = isHighValue ? REVEAL_TIMING.lockDelayHigh : REVEAL_TIMING.lockDelayLow;

        setTimeout(() => {
          setLockedSlots(prev => new Set([...prev, pid]));
          lockIdx++;
          setTimeout(lockNext, REVEAL_TIMING.betweenPlayers);
        }, lockDelay);
      };

      // Start locking after initial spin period
      setTimeout(lockNext, REVEAL_TIMING.spinBeforeLock);
    };

    setTimeout(revealRoundSlotMachine, REVEAL_TIMING.initialDelay);
  }, []);

  const handleJoin = async () => {
    setJoining(true);
    try {
      const res = await fetch(`/api/battles/${battle.id}/join`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) { addToast({ title: t('lobby.joinFailed'), description: data.error, variant: 'destructive' }); return; }
      addToast({ title: t('lobby.joinedTitle'), description: t('lobby.joinedDesc') });
      if (data.battle) setBattle(data.battle);
    } catch { addToast({ title: t('lobby.joinFailed'), variant: 'destructive' }); }
    finally { setJoining(false); }
  };

  const handleReady = async () => {
    setReadyLoading(true);
    try {
      const isCurrentlyReady = myParticipant?.isReady;
      const res = await fetch(`/api/battles/${battle.id}/ready`, { method: isCurrentlyReady ? 'DELETE' : 'POST' });
      const data = await res.json();
      if (!res.ok) { addToast({ title: t('lobby.actionFailed'), description: data.error, variant: 'destructive' }); return; }
      addToast({ title: isCurrentlyReady ? t('lobby.readyRemoved') : t('lobby.ready') });
    } catch { addToast({ title: t('lobby.actionFailed'), variant: 'destructive' }); }
    finally { setReadyLoading(false); }
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      const res = await fetch(`/api/battles/${battle.id}/start`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) { addToast({ title: t('lobby.startFailed'), description: data.error, variant: 'destructive' }); return; }
      if (data.battle) {
        setBattle(data.battle);
        if (!animationPlayedRef.current) { animationPlayedRef.current = true; runRevealAnimation(data.battle); }
      }
    } catch { addToast({ title: t('lobby.startFailed'), variant: 'destructive' }); }
    finally { setStarting(false); }
  };

  const pullsByRound = battle.pulls?.reduce((acc, pull) => {
    if (!acc[pull.roundNumber]) acc[pull.roundNumber] = [];
    acc[pull.roundNumber].push(pull);
    return acc;
  }, {} as Record<number, BattlePull[]>) || {};

  const participantTotals: Record<string, number> = {};
  for (const p of battle.participants) participantTotals[p.id] = 0;
  for (const pull of battle.pulls || []) {
    if (revealedRounds.has(pull.roundNumber)) {
      participantTotals[pull.participantId] = (participantTotals[pull.participantId] || 0) + pull.coinValue;
    }
  }

  const useLowest = battle.winCondition === 'LOWEST';
  const sortedByScore = [...battle.participants]
    .map(p => ({ ...p, runningTotal: participantTotals[p.id] || 0 }))
    .sort((a, b) => useLowest ? a.runningTotal - b.runningTotal : b.runningTotal - a.runningTotal);

  // Transfer pulls for the live winner reveal card — uses DB flag first,
  // falls back to reconstructing from battle mode (lowest/highest loser card).
  // Same logic as BattleClient.tsx so the post-battle static page matches.
  const transferredPulls = useMemo(() => {
    const flagged = (battle.pulls || []).filter(p => p.transferredToUserId);
    if (flagged.length > 0) return flagged;
    if (!battle.winnerId) return [];
    if (!['LOWEST_CARD', 'HIGHEST_CARD'].includes(battle.battleMode)) return [];
    const pickLowest = battle.battleMode === 'LOWEST_CARD';
    const losers = battle.participants.filter(p => p.userId !== battle.winnerId);
    const out: BattlePull[] = [];
    for (const loser of losers) {
      const lp = (battle.pulls || [])
        .filter(p => p.participantId === loser.id)
        .sort((a, b) =>
          a.coinValue !== b.coinValue
            ? a.coinValue - b.coinValue
            : a.roundNumber - b.roundNumber
        );
      if (!lp.length) continue;
      const chosen = pickLowest ? lp[0] : lp[lp.length - 1];
      out.push({ ...chosen, transferredToUserId: battle.winnerId });
    }
    return out;
  }, [battle.pulls, battle.participants, battle.battleMode, battle.winnerId]);

  const emptySlots = battle.maxParticipants - battle.participants.length;
  const colorFor = (participantId: string) => {
    const idx = battle.participants.findIndex(p => p.id === participantId);
    return PLAYER_COLORS[(idx < 0 ? 0 : idx) % PLAYER_COLORS.length];
  };
  const backdropImage = battle.roundBoxes?.[0]?.box.imageUrl || battle.box?.imageUrl || null;

  return (
    <div className="relative min-h-screen font-display">
      <BattleBackdrop imageUrl={backdropImage} />

      <div className="relative container py-10 sm:py-14 max-w-5xl">
        <Link href="/battles" className="inline-flex items-center gap-2 text-[#8888aa] hover:text-white mb-6 transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" /> {t('lobby.backToBattles')}
        </Link>

        {/* ── Battle Header ── */}
        <div className={`${BATTLE_PANEL} p-5 mb-6`}>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3">
              {(battle.roundBoxes && battle.roundBoxes.length > 0) ? (
                <div className="flex -space-x-2 shrink-0">
                  {[...new Map(battle.roundBoxes.map(rb => [rb.boxId, rb])).values()].slice(0, 3).map((rb, i) => (
                    <div key={rb.boxId} className="w-10 h-10 rounded-lg overflow-hidden bg-[#100d22] border-2 border-[#12123a]" style={{ zIndex: 3 - i }}>
                      <img src={rb.box.imageUrl} alt="" className="w-full h-full object-cover" />
                    </div>
                  ))}
                </div>
              ) : battle.box?.imageUrl ? (
                <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-[#100d22]">
                  <img src={battle.box.imageUrl} alt="" className="w-full h-full object-cover" />
                </div>
              ) : null}
              <div>
                <h1 className="text-lg font-bold text-white">
                  {battle.roundBoxes && battle.roundBoxes.length > 0
                    ? (() => {
                        const unique = [...new Set(battle.roundBoxes.map(rb => rb.box.name))];
                        return unique.length === 1 ? unique[0] : `${unique.length} ${t('boxMix')}`;
                      })()
                    : battle.box?.name || t('detail.battle')}
                </h1>
                <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-[#666688]">
                  <span>{battle.rounds} {t('rounds')}</span>
                  <span>·</span>
                  <span>{t(`modeLabelsShort.${battle.battleMode}` as any)}</span>
                  <span>·</span>
                  <span>{t(`winConditionLabelsLong.${battle.winCondition}` as any)}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 text-amber-400 font-bold">
              <Coins className="w-4 h-4" />
              <span>{battle.entryFee} Coins</span>
            </div>
          </div>
        </div>

        {/* ── Lobby Phase: Player Seats + Timer ── */}
        {isLobbyPhase && !isDrawing && !battleComplete && (
          <>
            {/* Countdown / Timer */}
            {battle.status === 'OPEN' && lobbyMs > 0 && (
              <div className="mb-6 text-center">
                <div className={`inline-flex items-center gap-3 px-6 py-3 rounded-2xl border ${
                  lobbyMs < 60000 ? 'bg-red-500/10 border-red-500/20' : 'bg-amber-500/10 border-amber-500/20'
                }`}>
                  <Clock className={`w-5 h-5 ${lobbyMs < 60000 ? 'text-red-400' : 'text-amber-400'}`} />
                  <div>
                    <span className={`text-2xl font-bold font-mono ${lobbyMs < 60000 ? 'text-red-400' : 'text-amber-400'}`}>
                      {formatTimer(lobbyMs)}
                    </span>
                    <p className="text-xs text-[#666688]">{t('lobby.waitingForPlayers')}</p>
                  </div>
                </div>
              </div>
            )}

            {['FULL', 'READY'].includes(battle.status) && autoStartMs > 0 && (
              <div className="mb-6 text-center">
                <div className={`inline-flex items-center gap-3 px-6 py-3 rounded-2xl border ${
                  autoStartMs < 30000 ? 'bg-[#ff2ea6]/10 border-[#ff2ea6]/30' : 'bg-blue-500/10 border-blue-500/20'
                }`}>
                  <Play className={`w-5 h-5 ${autoStartMs < 30000 ? 'text-[#ff2ea6]' : 'text-blue-400'}`} />
                  <div>
                    <span className={`text-2xl font-bold font-mono ${autoStartMs < 30000 ? 'text-[#ff2ea6]' : 'text-blue-400'}`}>
                      {formatTimer(autoStartMs)}
                    </span>
                    <p className="text-xs text-[#666688]">
                      {allReady ? t('lobby.allReadyAutoStart') : t('lobby.readyCount', { ready: readyCount, total: battle.participants.length })}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Player Seats */}
            <div className={`${BATTLE_PANEL} p-6 sm:p-8 mb-6`}>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-sm font-semibold text-[#8888aa] uppercase tracking-wider">{t('lobby.participants')}</h2>
                <span className="text-xs font-semibold text-[#c8c8d8] px-2.5 py-1 rounded-full bg-white/5 border border-white/10 tabular-nums">
                  {battle.participants.length}/{battle.maxParticipants}
                </span>
              </div>

              <VersusRow
                vsLabel={t('lobby.vs')}
                vsSize={battle.maxParticipants > 2 ? 'sm' : 'lg'}
                items={[
                  ...battle.participants.map((p, i) => {
                    const color = colorFor(p.id);
                    return (
                      <motion.div
                        key={p.id}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="relative"
                      >
                        <div
                          className="w-32 h-40 rounded-2xl border flex flex-col items-center justify-center gap-3 transition-all duration-300 bg-[#0a0a2e]/80"
                          style={{
                            borderColor: p.isReady ? color : 'rgba(255,255,255,0.1)',
                            boxShadow: p.isReady ? `0 0 28px ${color}40, inset 0 0 30px ${color}14` : undefined,
                          }}
                        >
                          <PlayerAvatar name={p.user.name} color={color} size={56} highlight={p.isReady} />
                          <span className="text-sm text-white font-semibold truncate max-w-[110px] text-center">
                            {p.user.name || t('lobby.playerFallback')}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase tracking-widest ${p.isReady ? '' : 'text-[#666688]'}`}
                            style={p.isReady ? { color } : undefined}
                          >
                            {p.isReady ? t('lobby.ready') : '…'}
                          </span>
                        </div>

                        {p.userId === battle.creatorId && (
                          <div className="absolute -top-2 -left-2 w-6 h-6 bg-amber-400 rounded-full flex items-center justify-center shadow-[0_0_12px_rgba(251,191,36,0.5)]">
                            <Crown className="w-3.5 h-3.5 text-black" />
                          </div>
                        )}

                        {p.isReady && (
                          <motion.div
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={{ type: 'spring', stiffness: 300, damping: 15 }}
                            className="absolute -top-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center"
                            style={{ background: color }}
                          >
                            <Check className="w-3.5 h-3.5 text-white" />
                          </motion.div>
                        )}

                        {canAddBattleBots && p.user.isBot && (
                          <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 text-[9px] px-2 py-0.5 bg-[#8b5cf6]/25 text-[#c4b5fd] border border-[#8b5cf6]/30 rounded-full font-semibold">
                            {t('lobby.bot')}
                          </div>
                        )}
                      </motion.div>
                    );
                  }),
                  ...Array.from({ length: emptySlots }).map((_, i) => (
                    <div
                      key={`empty-${i}`}
                      className="w-32 h-40 rounded-2xl border border-dashed border-[rgba(255,255,255,0.12)] flex flex-col items-center justify-center gap-3 bg-[#06061a]/60"
                    >
                      <div className="w-14 h-14 rounded-full border border-dashed border-[rgba(255,255,255,0.15)] flex items-center justify-center animate-pulse">
                        <Plus className="w-5 h-5 text-[#555577]" />
                      </div>
                      <span className="text-[11px] uppercase tracking-widest text-[#555577]">{t('lobby.free')}</span>
                    </div>
                  )),
                ]}
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-3 mb-6 justify-center">
              {canJoin && (
                <button
                  onClick={handleJoin}
                  disabled={joining}
                  className="px-8 py-3 bg-[#ff2ea6] text-white font-semibold rounded-xl hover:bg-[#E879F9] transition-all disabled:opacity-50 flex items-center gap-2"
                >
                  {joining ? t('lobby.joining') : <><Swords className="w-4 h-4" /> {t('lobby.joinBattle')}</>}
                </button>
              )}

              {isParticipant && (battle.status === 'FULL' || battle.status === 'READY') && (
                <button
                  onClick={handleReady}
                  disabled={readyLoading}
                  className={`px-8 py-3 font-semibold rounded-xl transition-all disabled:opacity-50 flex items-center gap-2 ${
                    myParticipant?.isReady
                      ? 'bg-[#ff2ea6]/20 text-[#E879F9] border border-[#ff2ea6]/30'
                      : 'bg-[#ff2ea6] text-white hover:bg-[#E879F9]'
                  }`}
                >
                  {readyLoading ? t('lobby.loading') : myParticipant?.isReady ? (
                    <><Check className="w-4 h-4" /> {t('lobby.ready')}</>
                  ) : (
                    <><Shield className="w-4 h-4" /> {t('lobby.markReady')}</>
                  )}
                </button>
              )}

              {canStart && (
                <button
                  onClick={handleStart}
                  disabled={starting}
                  className="px-8 py-3 bg-[#ff2ea6] text-white font-semibold rounded-xl hover:bg-[#E879F9] transition-all disabled:opacity-50 flex items-center gap-2"
                >
                  {starting ? (
                    <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> {t('lobby.starting')}</>
                  ) : (
                    <><Play className="w-4 h-4" /> {t('lobby.startBattle')}</>
                  )}
                </button>
              )}
            </div>

            {canAddBattleBots && battle.status === 'OPEN' && (
              <div className="mb-6">
                <AddBotsControl battleId={battle.id} maxSlots={emptySlots} />
              </div>
            )}
          </>
        )}

        {/* ── Live Scoreboard during reveal ── */}
        {(isDrawing || battleComplete) && !showWinnerReveal && (
          <div className={`${BATTLE_PANEL} p-5 mb-6`}>
            <div className="flex items-center gap-2 mb-4">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-semibold text-[#8888aa] uppercase tracking-wider">{t('lobby.liveScoreboard')}</span>
            </div>
            <div className="space-y-2">
              {sortedByScore.map((p, i) => {
                const maxTotal = Math.max(...sortedByScore.map(s => s.runningTotal), 1);
                const barWidth = maxTotal > 0 ? (p.runningTotal / maxTotal) * 100 : 0;
                return (
                  <div key={p.id} className="flex items-center gap-3">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      i === 0 ? 'bg-amber-400 text-black shadow-[0_0_12px_rgba(251,191,36,0.5)]' : 'bg-white/5 text-[#8888aa]'
                    }`}>{i + 1}</div>
                    <span className="text-white text-sm font-medium w-28 truncate">{p.user.name || p.user.email}</span>
                    <div className="flex-1 h-6 bg-[#06061a]/80 border border-white/5 rounded-full overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        style={{
                          background: `linear-gradient(90deg, ${colorFor(p.id)}66, ${colorFor(p.id)})`,
                          boxShadow: i === 0 ? `0 0 14px ${colorFor(p.id)}88` : undefined,
                        }}
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(barWidth, 2)}%` }}
                        transition={{ duration: 0.8, ease: 'easeOut' }}
                      />
                    </div>
                    <motion.span
                      key={p.runningTotal}
                      className="text-amber-400 font-bold text-sm w-20 text-right tabular-nums"
                      initial={{ scale: 1.3, color: '#ff2ea6' }}
                      animate={{ scale: 1, color: '#fbbf24' }}
                      transition={{ duration: 0.4 }}
                    >
                      {p.runningTotal.toFixed(2)}
                    </motion.span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Slot Machine Round Reveal ── */}
        {(isDrawing || battleComplete) && !showWinnerReveal && Object.keys(pullsByRound).length > 0 && (
          <div className="space-y-4 mb-6">
            <h2 className="text-sm font-semibold text-[#8888aa] uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#ff2ea6]" /> {t('lobby.roundResults')}
            </h2>

            {/* Current round: slot machine reels */}
            {currentRevealRound > 0 && !revealedRounds.has(currentRevealRound) && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className={`${BATTLE_PANEL} overflow-hidden !border-[#ff2ea6]/40`}
              >
                <div className="bg-gradient-to-r from-[#ff2ea6]/15 via-[#8b5cf6]/10 to-[#23e6ff]/10 border-b border-white/5 px-5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#ff2ea6] animate-pulse" />
                    <span className="text-sm font-bold text-white">{t('detail.roundLabel')} {currentRevealRound}</span>
                    {battle.roundBoxes && battle.roundBoxes.length > 0 && (() => {
                      const rb = battle.roundBoxes!.find(r => r.roundNumber === currentRevealRound);
                      return rb ? (
                        <span className="text-xs text-[#8888aa] flex items-center gap-1.5">
                          <img src={rb.box.imageUrl} alt="" className="w-4 h-4 rounded object-cover" />
                          {rb.box.name}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <span className="text-xs text-[#666688]">{currentRevealRound}/{battle.rounds}</span>
                </div>
                <div className="p-6">
                  <VersusRow
                    vsLabel={t('lobby.vs')}
                    vsSize={battle.participants.length > 2 ? 'sm' : 'md'}
                    items={battle.participants.map((participant) => {
                      const pull = (pullsByRound[currentRevealRound] || []).find(p => p.participantId === participant.id);
                      const isLocked = lockedSlots.has(participant.id);
                      const allImages = (battle.pulls || []).filter(p => p.itemImage).map(p => p.itemImage!);
                      const pName = participant.user.name || t('lobby.playerFallback');

                      return (
                        <div key={participant.id} className="w-full max-w-[220px] sm:flex-1">
                          {/* Player name tag */}
                          <div className="flex items-center justify-center gap-2 mb-3">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ background: colorFor(participant.id), boxShadow: `0 0 8px ${colorFor(participant.id)}` }}
                            />
                            <span
                              className="text-xs font-bold uppercase tracking-wider truncate"
                              style={{ color: isLocked ? colorFor(participant.id) : '#8888aa' }}
                            >
                              {pName}
                            </span>
                            {isLocked ? (
                              <motion.div
                                initial={{ scale: 0 }}
                                animate={{ scale: 1 }}
                                transition={{ type: 'spring', stiffness: 400, damping: 15 }}
                              >
                                <Check className="w-4 h-4 text-emerald-400" />
                              </motion.div>
                            ) : (
                              <div className="w-4 h-4 border-2 border-[#ff2ea6]/40 border-t-[#ff2ea6] rounded-full animate-spin" />
                            )}
                          </div>

                          {/* Slot reel container */}
                          <div className={`relative rounded-xl border-2 overflow-hidden transition-all duration-500 ${
                            isLocked
                              ? `${getRarityColor(pull?.itemRarity || null)} bg-[#0a0a2e]`
                              : 'border-[rgba(255,255,255,0.12)] bg-[#06061a]'
                          }`} style={{ height: 280 }}>
                            {isLocked && pull ? (
                              /* Locked: show the actual card */
                              <motion.div
                                initial={{ scale: 1.1, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                                className="flex flex-col items-center justify-center h-full p-4 text-center"
                              >
                                {/* Lock-in flash */}
                                <motion.div
                                  initial={{ opacity: 0.8 }}
                                  animate={{ opacity: 0 }}
                                  transition={{ duration: 0.6 }}
                                  className="absolute inset-0 bg-white/20 rounded-xl pointer-events-none"
                                />
                                {pull.itemImage ? (
                                  <motion.div
                                    initial={{ y: -10 }}
                                    animate={{ y: 0 }}
                                    transition={{ type: 'spring', stiffness: 200, damping: 15, delay: 0.1 }}
                                    className="relative w-24 aspect-[63/88] mb-3 overflow-hidden rounded-lg bg-[#100d22]"
                                  >
                                    <img src={pull.itemImage} alt={pull.itemName || ''} className="absolute inset-0 w-full h-full object-contain" />
                                  </motion.div>
                                ) : (
                                  <div className="w-24 h-32 mb-3 bg-[#100d22] rounded-lg flex items-center justify-center">
                                    <span className="text-[#555577] text-2xl">?</span>
                                  </div>
                                )}
                                <motion.div
                                  initial={{ opacity: 0, y: 5 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{ delay: 0.2 }}
                                >
                                  <div className="text-sm text-white font-semibold truncate max-w-[180px] mb-0.5">{pull.itemName || '?'}</div>
                                  {pull.itemRarity && (
                                    <div className="text-[10px] text-[#8888aa] uppercase tracking-wider mb-1">{pull.itemRarity}</div>
                                  )}
                                </motion.div>
                                <motion.div
                                  initial={{ scale: 0, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={{ delay: 0.3, type: 'spring', stiffness: 300 }}
                                  className="text-amber-400 font-bold text-lg"
                                >
                                  {pull.coinValue.toFixed(2)}
                                </motion.div>
                              </motion.div>
                            ) : (
                              /* Spinning: rapid vertical scroll of card images */
                              <div className="relative w-full h-full overflow-hidden">
                                {/* Spinning cards */}
                                <div
                                  className="absolute inset-0 flex flex-col items-center"
                                  style={{ transform: `translateY(-${spinOffset % 600}px)` }}
                                >
                                  {Array.from({ length: 12 }).map((_, idx) => {
                                    const img = allImages.length > 0 ? allImages[(idx + battle.participants.indexOf(participant)) % allImages.length] : null;
                                    return (
                                      <div key={idx} className="w-20 h-28 my-2 shrink-0 rounded-lg overflow-hidden opacity-60" style={{ filter: 'blur(2px)' }}>
                                        {img ? (
                                          <img src={img} alt="" className="w-full h-full object-cover" />
                                        ) : (
                                          <div className="w-full h-full bg-[#100d22] flex items-center justify-center">
                                            <span className="text-[#333355]">?</span>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                                {/* Gradient fade top/bottom */}
                                <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#06061a] to-transparent z-10 pointer-events-none" />
                                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#06061a] to-transparent z-10 pointer-events-none" />
                                {/* Center highlight line */}
                                <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 h-32 border-2 border-[#ff2ea6]/30 rounded-lg z-20 pointer-events-none" />
                                {/* SPINNING label */}
                                <div className="absolute inset-0 flex items-end justify-center pb-4 z-30">
                                  <span className="text-[10px] uppercase tracking-widest text-[#ff2ea6]/60 font-bold">Spinning...</span>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Value display below reel */}
                          <div className="mt-2 text-center h-6">
                            {isLocked && pull && (
                              <motion.span
                                initial={{ opacity: 0, y: 5 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="text-sm font-bold text-amber-400"
                              >
                                {pull.coinValue.toFixed(2)} Coins
                              </motion.span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  />
                </div>
              </motion.div>
            )}

            {/* Previously revealed rounds (collapsed summary) */}
            {Array.from({ length: battle.rounds }, (_, i) => i + 1).map((round) => {
              const roundPulls = pullsByRound[round] || [];
              const isRevealed = revealedRounds.has(round);

              if (!isRevealed && round !== currentRevealRound) {
                return (
                  <div key={round} className="bg-[#06061a]/50 border border-dashed border-[rgba(255,255,255,0.07)] rounded-xl p-4 flex items-center justify-center">
                    <span className="text-[#444466] text-sm">{t('detail.roundLabel')} {round}</span>
                  </div>
                );
              }

              if (!isRevealed) return null;

              const roundHighest = Math.max(...roundPulls.map(p => p.coinValue));
              const roundWinner = roundPulls.find(p => p.coinValue === roundHighest);

              return (
                <motion.div
                  key={round}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4 }}
                  className={`${BATTLE_PANEL_SUBTLE} overflow-hidden`}
                >
                  <div className="px-4 py-2.5 bg-white/[0.03] border-b border-white/5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white">{t('detail.roundLabel')} {round}</span>
                      {battle.roundBoxes && battle.roundBoxes.length > 0 && (() => {
                        const rb = battle.roundBoxes!.find(r => r.roundNumber === round);
                        return rb ? (
                          <span className="text-[10px] text-[#8888aa] flex items-center gap-1">
                            <img src={rb.box.imageUrl} alt="" className="w-3 h-3 rounded object-cover" />
                            {rb.box.name}
                          </span>
                        ) : null;
                      })()}
                    </div>
                    <span className="text-[10px] text-[#444466]">{round}/{battle.rounds}</span>
                  </div>
                  <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
                    {roundPulls.map((pull) => {
                      const pName = battle.participants.find(p => p.id === pull.participantId)?.user?.name || '?';
                      const isRoundBest = pull.coinValue === roundHighest && roundPulls.filter(p => p.coinValue === roundHighest).length === 1;
                      const isTransferred = !!pull.transferredToUserId;

                      return (
                        <div
                          key={pull.id}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                            isRoundBest ? 'border-[#ff2ea6]/40 bg-[#ff2ea6]/5' : 'border-[rgba(255,255,255,0.06)] bg-[#06061a]/60'
                          } ${isTransferred ? 'opacity-60' : ''}`}
                        >
                          {pull.itemImage ? (
                            <img src={pull.itemImage} alt="" className="w-8 h-11 rounded object-contain bg-[#100d22] shrink-0" />
                          ) : (
                            <div className="w-8 h-11 rounded bg-[#100d22] flex items-center justify-center shrink-0">
                              <span className="text-[#555577] text-xs">?</span>
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-[10px] text-[#666688] truncate">{pName}</div>
                            <div className="text-xs text-white font-medium truncate max-w-[100px]">{pull.itemName || '?'}</div>
                            <div className={`text-xs font-bold ${isRoundBest ? 'text-[#ff2ea6]' : 'text-amber-400'}`}>{pull.coinValue.toFixed(2)}</div>
                          </div>
                          {isRoundBest && <Star className="w-3 h-3 text-[#ff2ea6] shrink-0" />}
                          {isTransferred && <span className="text-[8px] text-red-400 shrink-0">↗</span>}
                        </div>
                      );
                    })}
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* ── Winner Reveal ── */}
        <AnimatePresence>
          {showWinnerReveal && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }} className="mb-6">
              {battle.status === 'FINISHED_DRAW' ? (
                <motion.div
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.6, ease: 'easeOut' }}
                  className={`${BATTLE_PANEL} !rounded-3xl !border-[#23e6ff]/30 p-10 text-center`}
                >
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.3, type: 'spring', stiffness: 200 }} className="text-5xl sm:text-7xl mb-5">
                    🤝
                  </motion.div>
                  <h2 className="text-3xl font-bold text-white mb-3">{t('lobby.drawResult')}</h2>
                  <p className="text-[#8888aa] text-lg max-w-md mx-auto">{t('lobby.drawResultDesc')}</p>
                  <VersusRow
                    className="mt-6"
                    vsLabel={t('lobby.vs')}
                    vsSize="sm"
                    items={battle.participants.map(p => (
                      <div key={p.id} className="text-center px-2">
                        <div className="flex justify-center mb-2">
                          <PlayerAvatar name={p.user.name} color={colorFor(p.id)} size={56} />
                        </div>
                        <div className="text-white text-sm font-medium">{p.user.name || p.user.email}</div>
                        <div className="text-amber-400 font-bold tabular-nums">{(participantTotals[p.id] || 0).toFixed(2)}</div>
                      </div>
                    ))}
                  />
                </motion.div>
              ) : battle.winnerId ? (
                <motion.div
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.6, ease: 'easeOut' }}
                  className="relative overflow-hidden"
                >
                  <div className="absolute inset-0 bg-gradient-to-b from-[#ff2ea6]/8 via-transparent to-transparent rounded-3xl" />
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[min(600px,100vw)] h-[300px] bg-[#ff2ea6]/5 rounded-full blur-[100px]" />

                  <div className={`relative ${BATTLE_PANEL} !rounded-3xl p-6 sm:p-10 ${
                    battle.winnerId === currentUserId ? '!border-[#ff2ea6]/50' : ''
                  }`}>
                    <div className="flex justify-center mb-6">
                      <motion.div
                        initial={{ y: -60, opacity: 0, scale: 0.3 }}
                        animate={{ y: 0, opacity: 1, scale: 1 }}
                        transition={{ delay: 0.2, type: 'spring', stiffness: 150, damping: 12 }}
                        className="relative"
                      >
                        <div className="w-24 h-24 rounded-full bg-gradient-to-br from-amber-400 via-yellow-300 to-amber-500 flex items-center justify-center shadow-[0_0_60px_rgba(251,191,36,0.4)]">
                          <Trophy className="w-12 h-12 text-black" />
                        </div>
                        <motion.div
                          initial={{ scale: 0 }}
                          animate={{ scale: [0, 1.5, 1] }}
                          transition={{ delay: 0.6, duration: 0.5 }}
                          className="absolute -top-1 -right-1 w-8 h-8 bg-[#ff2ea6] rounded-full flex items-center justify-center"
                        >
                          <Crown className="w-4 h-4 text-black" />
                        </motion.div>
                      </motion.div>
                    </div>

                    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="text-center mb-8">
                      {battle.winnerId === currentUserId ? (
                        <>
                          <h2 className="text-4xl font-bold text-[#ff2ea6] mb-2">{t('detail.youWon')}</h2>
                          <p className="text-[#8888aa] text-lg">{t('detail.congrats')}</p>
                        </>
                      ) : (
                        <>
                          <h2 className="text-4xl font-bold text-white mb-2">{battle.winner?.name || t('lobby.playerFallback')} {t('detail.wins')}</h2>
                          <p className="text-[#8888aa] text-lg">{t('detail.betterLuck')}</p>
                        </>
                      )}
                    </motion.div>

                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.7 }}
                      className="mb-8 max-w-2xl mx-auto w-full px-2"
                    >
                      <VersusRow
                        vsLabel={t('lobby.vs')}
                        vsSize="sm"
                        items={sortedByScore.map((p, i) => {
                          const isWinner = p.userId === battle.winnerId;
                          const color = colorFor(p.id);
                          return (
                            <motion.div
                              key={p.id}
                              initial={{ scale: 0.8, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{ delay: 0.8 + i * 0.15 }}
                              className="w-full sm:flex-1 rounded-2xl p-5 text-center border bg-[#06061a]/70"
                              style={{
                                borderColor: isWinner ? `${color}80` : 'rgba(255,255,255,0.08)',
                                boxShadow: isWinner ? `0 0 30px ${color}30` : undefined,
                              }}
                            >
                              <div className="flex justify-center mb-3">
                                <PlayerAvatar name={p.user.name} color={color} size={48} highlight={isWinner} />
                              </div>
                              <div className="text-white font-semibold mb-1 truncate">{p.user.name || p.user.email}</div>
                              <div className={`text-2xl font-bold tabular-nums ${isWinner ? 'text-white' : 'text-amber-400'}`}>
                                {p.runningTotal.toFixed(2)}
                              </div>
                              {isWinner && <Crown className="w-5 h-5 text-amber-400 mx-auto mt-2" />}
                            </motion.div>
                          );
                        })}
                      />
                    </motion.div>

                    {/* Card Transfer Animation — fires right after the winner announcement
                        so the player immediately sees the loot moving to the winner. */}
                    {battle.winnerId && transferredPulls.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 1.0 }}
                        className="max-w-2xl mx-auto w-full px-2 mb-6"
                      >
                        <CardTransferAnimation
                          transferredPulls={transferredPulls}
                          participants={battle.participants}
                          winnerId={battle.winnerId}
                          currentUserId={currentUserId}
                          embedded
                        />
                      </motion.div>
                    )}

                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4 }} className="text-center">
                      <div className="inline-flex items-center gap-2 px-4 py-2 bg-[#12123a] rounded-full text-sm">
                        <Zap className="w-4 h-4 text-[#ff2ea6]" />
                        <span className="text-[#8888aa]">
                          {battle.battleMode === 'LOWEST_CARD' && t('lobby.lowestCardTransfer')}
                          {battle.battleMode === 'HIGHEST_CARD' && t('lobby.highestCardTransfer')}
                        </span>
                      </div>
                    </motion.div>
                  </div>
                </motion.div>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Post-battle actions */}
        {battleComplete && (
          <div className="flex gap-3 justify-center">
            <Link href="/battles" className="px-6 py-3 bg-[#0a0a2e]/80 backdrop-blur-xl text-white font-semibold rounded-xl hover:border-[#ff2ea6]/40 transition-all border border-[rgba(255,255,255,0.1)]">
              {t('detail.backToLobby')}
            </Link>
            <Link href="/battles/create" className="px-6 py-3 bg-[#ff2ea6] text-white font-semibold rounded-xl hover:bg-[#E879F9] transition-all">
              {t('detail.newBattle')}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
