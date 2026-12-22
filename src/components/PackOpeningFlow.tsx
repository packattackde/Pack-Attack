'use client';

import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue, useTransform, useSpring, AnimatePresence } from 'framer-motion';
import { useTranslations } from 'next-intl';
import { Coins } from 'lucide-react';
import { NeonForgeBoosterPack, PACK_TEAR_SEAM_TOP } from '@/components/NeonForgeBoosterPack';
import { useCoarsePointer } from '@/hooks/use-coarse-pointer';
import type { OpeningPull } from '@/lib/pack-opening-pulls';

function formatCoinValue(value: number): string {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toFixed(2);
}

/** Keep the tear seam on screen in short and landscape viewports. */
const PACK_OPENING_WIDTH = 'min(280px, calc(100vw - 1.5rem), calc((100vh - 9rem) * 210 / 370), calc((100dvh - 9rem) * 210 / 370))';
const EMERGING_CARD_WIDTH = 'min(180px, 38vw)';
const REVEAL_CARD_WIDTH = 'min(240px, calc(100vw - 2rem), calc((100vh - 11rem) * 5 / 7), calc((100dvh - 11rem) * 5 / 7))';

function CardFaceImage({ src, alt }: { src: string; alt: string }) {
  return (
    // Native img: next/image fill often paints blank inside a transformed reveal on WebKit.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className="h-full w-full object-contain bg-black rounded-xl"
      loading="eager"
      decoding="sync"
      draggable={false}
    />
  );
}

/** Safari and iOS flatten 3D card flips, which paints the pull blank or upside down. */
function useSafeCardFlip(isCoarsePointer: boolean) {
  const [safe, setSafe] = useState(isCoarsePointer);

  useEffect(() => {
    const ua = navigator.userAgent;
    const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const safari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua);
    setSafe(isCoarsePointer || iOS || safari);
  }, [isCoarsePointer]);

  return safe;
}

/** Native img so the back is not lazy-loaded by next/image during the flip animation. */
function CardBackImage({ src, alt }: { src: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className="h-full w-full object-cover"
      loading="eager"
      decoding="sync"
      fetchPriority="high"
      draggable={false}
    />
  );
}

// ─── Types ──────────────────────────────────────────────────────────

interface PackOpeningFlowProps {
  pulls: OpeningPull[];
  boxName: string;
  cardsPerPack: number;
  heroImageUrl?: string | null;
  /** Rarity of the box chase card — used for pre-reveal pack FX (never the rolled pull). */
  chaseRarity?: string | null;
  game?: string;
  cardBackUrl?: string | null;
  bestPullId: string | null;
  onComplete: () => void;
  onSkip: () => void;
  /** Mockup / accessibility: one click on tear line runs full rip (no drag). */
  oneClickRip?: boolean;
}

type Phase = 'booster' | 'emerging' | 'revealing' | 'bestPull';
type BoosterSubPhase = 'tilt' | 'tearing' | 'torn' | 'glow';
type RarityTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

// ─── Rarity helpers ─────────────────────────────────────────────────

function getRarityTier(rarity?: string | null): RarityTier {
  const r = (rarity ?? '').toLowerCase().trim();
  if (r.includes('secret') || r.includes('legendary') || r.includes('mythic') || r.includes('alt art') || r.includes('gold') || r.includes('hyper')) return 'legendary';
  if (r.includes('ultra') || r.includes('super') || r.includes('epic') || r.includes('illustration') || r.includes('full art') || r.includes('vmax') || r.includes('vstar')) return 'epic';
  if (r.includes('rare') || r.includes('holo') || r.includes('promo')) return 'rare';
  if (r.includes('uncommon')) return 'uncommon';
  return 'common';
}

const RARITY_COLORS: Record<RarityTier, { particle: string; glow: string; border: string; text: string; labelKey: string }> = {
  common:    { particle: '#8b8ba0', glow: 'rgba(139,139,160,0.4)',  border: '#6b7280', text: 'text-gray-300',   labelKey: 'common' as const },
  uncommon:  { particle: '#4ade80', glow: 'rgba(74,222,128,0.5)',   border: '#4ade80', text: 'text-[#E879F9]',  labelKey: 'uncommon' as const },
  rare:      { particle: '#60a5fa', glow: 'rgba(96,165,250,0.6)',   border: '#60a5fa', text: 'text-blue-400',   labelKey: 'rare' as const },
  epic:      { particle: '#a78bfa', glow: 'rgba(167,139,250,0.6)',  border: '#a78bfa', text: 'text-purple-400', labelKey: 'epic' as const },
  legendary: { particle: '#fbbf24', glow: 'rgba(251,191,36,0.7)',   border: '#fbbf24', text: 'text-amber-400',  labelKey: 'legendary' as const },
};

const RARITY_BUILDUP_MS: Record<RarityTier, number> = {
  common: 100,
  uncommon: 300,
  rare: 600,
  epic: 900,
  legendary: 1500,
};

// ─── SVG booster silhouette with crimped edges ──────────────────────

// ─── Component ──────────────────────────────────────────────────────

export function PackOpeningFlow({
  pulls,
  boxName,
  cardsPerPack,
  heroImageUrl,
  chaseRarity,
  game,
  cardBackUrl,
  bestPullId,
  onComplete,
  onSkip,
  oneClickRip = false,
}: PackOpeningFlowProps) {
  const t = useTranslations('packFlow');
  const isCoarsePointer = useCoarsePointer();
  const safeCardFlip = useSafeCardFlip(isCoarsePointer);
  const [touchUi, setTouchUi] = useState(false);

  useEffect(() => {
    const update = () => {
      setTouchUi(
        isCoarsePointer ||
        window.matchMedia('(pointer: coarse), (hover: none)').matches ||
        navigator.maxTouchPoints > 0 ||
        window.innerWidth < 1024
      );
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [isCoarsePointer]);

  useEffect(() => {
    if (!cardBackUrl) return;
    const img = new window.Image();
    img.src = cardBackUrl;
  }, [cardBackUrl]);

  useEffect(() => {
    if (pulls.length === 0) onComplete();
  }, [pulls.length, onComplete]);

  // Lock chase art on the sealed pack for the whole opening (never swap to rolled pull).
  const sealedHeroUrl = useRef<string | null>(heroImageUrl ?? null);

  const preRevealGlowTier = getRarityTier(chaseRarity);

  // ── Main phase ──
  const [phase, setPhase] = useState<Phase>('booster');

  // ── Booster sub-phase ──
  const [boosterPhase, setBoosterPhase] = useState<BoosterSubPhase>('tilt');
  const [tearProgress, setTearProgress] = useState(0);
  const [tearPoints, setTearPoints] = useState<{ x: number; y: number }[]>([]);
  const [particles, setParticles] = useState<{ id: number; x: number; color: string; size: number; dx: number; dy: number }[]>([]);

  // ── Revealing phase ──
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [buildupActive, setBuildupActive] = useState(false);
  const [buildupDone, setBuildupDone] = useState(false);
  const [infoVisible, setInfoVisible] = useState(false);

  // ── Refs ──
  const containerRef = useRef<HTMLDivElement>(null);
  const tearZoneRef = useRef<HTMLDivElement>(null);
  const isTearing = useRef(false);
  const tearOrigin = useRef<{ x: number; y: number } | null>(null);
  const particleId = useRef(0);
  const lastParticleTime = useRef(0);
  const tearTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // ── Custom cursor ──
  const cursorX = useMotionValue(-100);
  const cursorY = useMotionValue(-100);
  const [cursorPressed, setCursorPressed] = useState(false);

  // ── 3D tilt motion values ──
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [12, -12]), { stiffness: 150, damping: 20 });
  const tiltRotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-12, 12]), { stiffness: 150, damping: 20 });
  const holoAngle = useTransform(mouseX, [-0.5, 0.5], [100, 260]);
  const holoBackground = useTransform(holoAngle, (a: number) =>
    `linear-gradient(${a}deg, rgba(255,0,128,0.15), rgba(0,255,200,0.18), rgba(255,200,0,0.15), rgba(0,128,255,0.18), rgba(255,0,200,0.12))`
  );
  const specularLeft = useTransform(mouseX, [-0.5, 0.5], ['5%', '45%']);
  const specularTop = useTransform(mouseY, [-0.5, 0.5], ['8%', '42%']);

  // ── Derived values ──
  const bestPull = bestPullId ? pulls.find((p) => p.id === bestPullId) : null;
  const bestPullTier = bestPull ? getRarityTier(bestPull.card.rarity) : 'common';
  const showBestPull = Boolean(bestPull && bestPullTier !== 'common');

  const packFxTier =
    phase === 'booster' || phase === 'emerging' ? preRevealGlowTier : bestPullTier;

  // ─── Pointer handlers for tilt + cursor ───────────────────────────

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    cursorX.set(e.clientX);
    cursorY.set(e.clientY);

    if (phase !== 'booster' || boosterPhase !== 'tilt' || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    mouseX.set(x);
    mouseY.set(y);
  }, [phase, boosterPhase, mouseX, mouseY, cursorX, cursorY]);

  const handlePointerLeave = useCallback(() => {
    mouseX.set(0);
    mouseY.set(0);
  }, [mouseX, mouseY]);

  // ─── Tear interaction ─────────────────────────────────────────────

  const phaseRef = useRef(phase);
  const boosterPhaseRef = useRef(boosterPhase);
  const tearProgressRef = useRef(tearProgress);
  const touchUiRef = useRef(touchUi);
  phaseRef.current = phase;
  boosterPhaseRef.current = boosterPhase;
  tearProgressRef.current = tearProgress;
  touchUiRef.current = touchUi;

  const beginTear = useCallback((clientX: number, clientY: number, target?: HTMLElement | null, pointerId?: number) => {
    if (phaseRef.current !== 'booster') return;
    // A cancelled or short swipe used to leave the pack in "tearing", which ignored every later touch.
    if (boosterPhaseRef.current !== 'tilt' && boosterPhaseRef.current !== 'tearing') return;
    if (isTearing.current) return;
    if (target && pointerId != null) {
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Capture is optional; window-level moves still update the tear.
      }
    }
    tearOrigin.current = { x: clientX, y: clientY };
    isTearing.current = true;
    boosterPhaseRef.current = 'tearing';
    setBoosterPhase('tearing');
    setCursorPressed(true);
    mouseX.set(0);
    mouseY.set(0);
  }, [mouseX, mouseY]);

  const startTear = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    beginTear(e.clientX, e.clientY, e.currentTarget, e.pointerId);
  }, [beginTear]);

  const completeTear = useCallback(() => {
    if (phaseRef.current !== 'booster') return;
    if (boosterPhaseRef.current === 'torn' || boosterPhaseRef.current === 'glow') return;
    isTearing.current = false;
    tearOrigin.current = null;
    tearProgressRef.current = 100;
    setTearProgress(100);
    if ('vibrate' in navigator) navigator.vibrate([50, 30, 100]);
    if (oneClickRip) {
      boosterPhaseRef.current = 'glow';
      setBoosterPhase('glow');
      setPhase('emerging');
      return;
    }
    boosterPhaseRef.current = 'torn';
    setBoosterPhase('torn');
  }, [oneClickRip]);

  const moveTear = useCallback((e: { clientX: number; clientY: number; preventDefault?: () => void }) => {
    if (!isTearing.current || boosterPhaseRef.current !== 'tearing' || !tearZoneRef.current) return;
    e.preventDefault?.();

    const rect = tearZoneRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const y = e.clientY - rect.top;
    const pct = rect.width > 0 ? (x / rect.width) * 100 : 0;

    if (pct <= tearProgressRef.current + 0.3) return;
    tearProgressRef.current = pct;
    setTearProgress(pct);

    // Build jagged tear line
    const svgX = (x / rect.width) * 210;
    const centerY = 24;
    const jitter = (Math.random() - 0.5) * 14;
    const cursorOffset = ((y - rect.height / 2) / (rect.height / 2)) * 8;
    const svgY = centerY + cursorOffset + jitter;

    setTearPoints(prev => {
      if (prev.length === 0 || svgX - prev[prev.length - 1].x > 2) {
        return [...prev, { x: svgX, y: svgY }];
      }
      return prev;
    });

    // Spawn particles
    const now = Date.now();
    if (now - lastParticleTime.current > 30) {
      lastParticleTime.current = now;
      const count = pct > 70 ? 5 : pct > 40 ? 3 : 1;
      const rarityColors = RARITY_COLORS[packFxTier];
      const newParticles = Array.from({ length: count }, () => ({
        id: particleId.current++,
        x,
        color: pct < 35 ? 'rgba(255,255,255,0.4)' : rarityColors.particle,
        size: pct > 60 ? 4 + Math.random() * 3 : 2 + Math.random() * 2,
        dx: (Math.random() - 0.5) * 70,
        dy: -(50 + Math.random() * 70),
      }));
      setParticles(prev => [...prev, ...newParticles]);
      setTimeout(() => {
        setParticles(prev => prev.filter(p => !newParticles.find(np => np.id === p.id)));
      }, 1000);
    }

    // Haptic feedback
    if ('vibrate' in navigator) {
      if (Math.abs(pct - 30) < 1.5) navigator.vibrate(15);
      if (Math.abs(pct - 60) < 1.5) navigator.vibrate(25);
      if (Math.abs(pct - 85) < 1.5) navigator.vibrate([20, 15, 40]);
    }

    // Complete tear. Small landscape packs are narrow, so finish a nearly full swipe.
    if (pct >= 90) {
      isTearing.current = false;
      completeTear();
    }
  }, [packFxTier, completeTear]);

  const releaseTear = useCallback((allowTap: boolean, clientX?: number, clientY?: number) => {
    if (!isTearing.current) return;
    const origin = tearOrigin.current;
    const moved = origin && clientX != null && clientY != null
      ? Math.hypot(clientX - origin.x, clientY - origin.y)
      : Number.POSITIVE_INFINITY;
    isTearing.current = false;
    tearOrigin.current = null;
    setCursorPressed(false);
    if (tearProgressRef.current >= 82) {
      completeTear();
      return;
    }
    // Phones often tap the pack instead of finishing a precise seam swipe.
    if (allowTap && touchUiRef.current && moved < 16) {
      completeTear();
      return;
    }
    boosterPhaseRef.current = 'tilt';
    setBoosterPhase('tilt');
  }, [completeTear]);

  const endTear = useCallback((e?: { clientX: number; clientY: number }) => {
    releaseTear(true, e?.clientX, e?.clientY);
  }, [releaseTear]);

  const cancelTear = useCallback(() => {
    releaseTear(false);
  }, [releaseTear]);

  // Touch drags can leave the pack. Keep tracking on the window so a swipe still opens it.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!isTearing.current) return;
      moveTear(e);
    };
    const onUp = (e: PointerEvent) => {
      if (!isTearing.current) return;
      endTear(e);
    };
    const onCancel = () => {
      if (!isTearing.current) return;
      cancelTear();
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!isTearing.current) return;
      const touch = e.touches[0];
      if (!touch) return;
      moveTear({ clientX: touch.clientX, clientY: touch.clientY, preventDefault: () => e.preventDefault() });
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (!isTearing.current) return;
      const touch = e.changedTouches[0];
      endTear(touch ? { clientX: touch.clientX, clientY: touch.clientY } : undefined);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, [moveTear, endTear, cancelTear]);

  // Some phone browsers deliver touch events even when the pointer gesture is cancelled.
  useEffect(() => {
    const zone = tearZoneRef.current;
    if (!zone || phase !== 'booster') return;
    if (boosterPhase !== 'tilt' && boosterPhase !== 'tearing') return;
    const onTouchStart = (e: TouchEvent) => {
      if (isTearing.current) return;
      const touch = e.touches[0];
      if (!touch) return;
      e.preventDefault();
      beginTear(touch.clientX, touch.clientY);
    };
    zone.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => zone.removeEventListener('touchstart', onTouchStart);
  }, [phase, boosterPhase, beginTear]);

  const assistRipClick = useCallback(() => {
    if (phaseRef.current !== 'booster') return;
    if (boosterPhaseRef.current !== 'tilt' && boosterPhaseRef.current !== 'tearing') return;
    if (!oneClickRip && !touchUiRef.current) return;
    completeTear();
  }, [oneClickRip, completeTear]);

  // Manual tear: torn → glow → emerging (timeouts in effect — safe under React Strict Mode)
  useEffect(() => {
    if (oneClickRip || phase !== 'booster') return;
    if (boosterPhase === 'torn') {
      const t = setTimeout(() => setBoosterPhase('glow'), 800);
      return () => clearTimeout(t);
    }
    if (boosterPhase === 'glow') {
      const t = setTimeout(() => setPhase('emerging'), 400);
      return () => clearTimeout(t);
    }
  }, [oneClickRip, phase, boosterPhase]);

  // ─── Emerging → revealing transition ──────────────────────────────

  useEffect(() => {
    if (phase !== 'emerging') return;
    const totalDelay = oneClickRip ? 350 : pulls.length * 120 + 600;
    const timer = setTimeout(() => {
      setPhase('revealing');
    }, totalDelay);
    return () => clearTimeout(timer);
  }, [phase, pulls.length, oneClickRip]);

  // ─── Rarity buildup + auto-flip on reveal ─────────────────────────

  useEffect(() => {
    if (phase !== 'revealing') return;

    // Reset state for new card
    setCardFlipped(false);
    setBuildupActive(false);
    setBuildupDone(false);
    setInfoVisible(false);

    const currentPull = pulls[currentCardIndex];
    if (!currentPull?.card) return;

    const tier = getRarityTier(currentPull.card.rarity);
    const buildupMs = RARITY_BUILDUP_MS[tier];

    // Start buildup
    const buildupStart = setTimeout(() => {
      setBuildupActive(true);
    }, 50);

    // End buildup, trigger flip
    const flipTimer = setTimeout(() => {
      setBuildupDone(true);
      setCardFlipped(true);
    }, buildupMs + 50);

    // Show info after flip settles
    const infoTimer = setTimeout(() => {
      setInfoVisible(true);
    }, buildupMs + 600);

    return () => {
      clearTimeout(buildupStart);
      clearTimeout(flipTimer);
      clearTimeout(infoTimer);
    };
  }, [phase, currentCardIndex, pulls]);

  // Skip corrupt pull rows instead of mounting reveal UI with missing card data.
  useEffect(() => {
    if (phase !== 'revealing') return;
    const pull = pulls[currentCardIndex];
    if (pull?.card) return;

    if (currentCardIndex < pulls.length - 1) {
      setCurrentCardIndex((i) => i + 1);
    } else if (showBestPull) {
      setPhase('bestPull');
    } else {
      onComplete();
    }
  }, [phase, currentCardIndex, pulls, showBestPull, onComplete]);

  // ─── Advance to next card / bestPull / complete ───────────────────

  const advanceCard = useCallback(() => {
    if (phase !== 'revealing' || !infoVisible) return;

    if (currentCardIndex < pulls.length - 1) {
      setCurrentCardIndex(prev => prev + 1);
    } else if (showBestPull) {
      setPhase('bestPull');
    } else {
      onComplete();
    }
  }, [phase, infoVisible, currentCardIndex, pulls.length, showBestPull, onComplete]);

  useEffect(() => {
    if (!oneClickRip || phase !== 'revealing' || !infoVisible) return;
    const t = setTimeout(() => advanceCard(), 450);
    return () => clearTimeout(t);
  }, [oneClickRip, phase, infoVisible, currentCardIndex, advanceCard]);

  // ── Best pull ready guard (Bug #4) ──
  const [bestPullReady, setBestPullReady] = useState(false);

  // Reset bestPullReady when phase changes
  useEffect(() => {
    setBestPullReady(false);
  }, [phase]);

  // ─── Best pull auto-advance ───────────────────────────────────────

  useEffect(() => {
    if (phase !== 'bestPull') return;
    if (!bestPull?.card) {
      onComplete();
      return;
    }
    const readyTimer = setTimeout(() => setBestPullReady(true), 1500);
    const timer = setTimeout(() => {
      onComplete();
    }, 3000);
    return () => {
      clearTimeout(readyTimer);
      clearTimeout(timer);
    };
  }, [phase, bestPull, onComplete]);

  // ─── Cleanup tear timeouts on unmount ──────────────────────────────

  useEffect(() => {
    return () => {
      tearTimeoutsRef.current.forEach(t => clearTimeout(t));
      tearTimeoutsRef.current = [];
    };
  }, []);

  // ─── Build SVG tear line ──────────────────────────────────────────

  const tearLinePath = tearPoints.length > 1
    ? `M ${tearPoints[0].x},${tearPoints[0].y}` + tearPoints.slice(1).map(p => ` L ${p.x},${p.y}`).join('')
    : '';

  const tearLineColor = tearProgress < 20 ? '#23e6ff' : tearProgress < 50 ? '#ffffff' : '#ff2ea6';

  // ─── Card fan angles ──────────────────────────────────────────────

  const getFanAngle = (index: number, total: number) => {
    if (total <= 1) return 0;
    const spread = Math.min(total * 4, 20);
    return -spread / 2 + (spread / (total - 1)) * index;
  };

  // ─── Current card data ────────────────────────────────────────────

  const currentPull = pulls[currentCardIndex];
  const currentCard = currentPull?.card;
  const currentTier = currentCard ? getRarityTier(currentCard.rarity) : 'common';
  const currentColors = RARITY_COLORS[currentTier];

  const bestColors = bestPull
    ? RARITY_COLORS[getRarityTier(bestPull.card.rarity)]
    : RARITY_COLORS.common;

  // ── Pre-computed random particle data (Bug #2) ──
  const buildupParticleData = useMemo(() =>
    Array.from({ length: 12 }, () => ({
      width: 4 + Math.random() * 4,
      height: 4 + Math.random() * 4,
      initialX: (Math.random() - 0.5) * 300,
      initialY: (Math.random() - 0.5) * 400,
      animateX: (Math.random() - 0.5) * 40,
      animateY: (Math.random() - 0.5) * 40,
    }))
  , [currentCardIndex]);

  const orbitParticleData = useMemo(() =>
    Array.from({ length: 16 }, (_, i) => ({
      width: 4 + Math.random() * 4,
      height: 4 + Math.random() * 4,
      radius: 180 + Math.random() * 40,
      duration: 3 + Math.random() * 2,
    }))
  , [bestPullId]);

  // ─── Render ───────────────────────────────────────────────────────

  const overlay = (
    <div
      ref={containerRef}
      data-pack-opening=""
      className="fixed inset-0 z-[10050] flex items-center justify-center overflow-hidden select-none bg-[#06061a] overscroll-none [&_*]:select-none supports-[height:100dvh]:min-h-[100dvh] supports-[height:100dvh]:max-h-[100dvh]"
      style={{
        cursor: isCoarsePointer ? 'auto' : 'none',
        touchAction: phase === 'booster' ? 'none' : 'manipulation',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
        background:
          'radial-gradient(ellipse 55% 45% at 50% 38%, rgba(255,46,166,0.18), transparent), radial-gradient(ellipse 40% 35% at 80% 80%, rgba(35,230,255,0.1), transparent), #06061a',
      }}
      onPointerMove={isCoarsePointer ? undefined : handlePointerMove}
      onPointerLeave={isCoarsePointer ? undefined : handlePointerLeave}
      onClick={phase === 'revealing' ? advanceCard : phase === 'bestPull' ? (bestPullReady ? onComplete : undefined) : undefined}
    >
      {/* ═══ BOOSTER PACK ═══ */}
      <AnimatePresence>
        {(phase === 'booster' || phase === 'emerging' || phase === 'revealing' || phase === 'bestPull') && (
          <motion.div
            className="absolute max-w-full"
            style={{ width: PACK_OPENING_WIDTH, aspectRatio: '210 / 370' }}
            animate={
              phase === 'booster' && (boosterPhase === 'torn' || boosterPhase === 'glow')
                ? { scale: 0.85, y: 30 }
                : phase === 'emerging'
                ? { scale: 0.9, y: 80 }
                : phase === 'revealing' || phase === 'bestPull'
                ? { scale: 0.4, y: 200, opacity: 0.15 }
                : { scale: 1, y: 0 }
            }
            transition={{ type: 'spring', stiffness: 100, damping: 20 }}
          >
            {/* Tilting pack wrapper — flat (no preserve-3d, no translateZ) */}
            <motion.div
              className="w-full h-full relative"
              style={{
                rotateX: phase === 'booster' && boosterPhase === 'tilt' ? rotateX : 0,
                rotateY: phase === 'booster' && boosterPhase === 'tilt' ? tiltRotateY : 0,
              }}
            >
              <div className="absolute inset-0 flex items-center justify-center">
                <NeonForgeBoosterPack
                  variant="opening"
                  boxName={boxName}
                  cardsPerPack={cardsPerPack}
                  heroImageUrl={sealedHeroUrl.current}
                  game={game}
                  idSuffix="opening"
                  revealGlow={boosterPhase === 'glow'}
                  tearLineActive={boosterPhase === 'tilt' || boosterPhase === 'tearing'}
                  tearProgress={tearProgress}
                  overlay={
                    <>
                      <motion.div
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background: holoBackground,
                          mixBlendMode: 'color-dodge',
                        }}
                      />
                      <motion.div
                        className="pointer-events-none absolute h-32 w-32 rounded-full"
                        style={{
                          background: 'radial-gradient(circle, rgba(255,255,255,0.18), transparent 60%)',
                          left: specularLeft,
                          top: specularTop,
                          mixBlendMode: 'overlay',
                        }}
                      />
                    </>
                  }
                />
              </div>
            </motion.div>

            {/* Tear Zone overlay */}
            {phase === 'booster' && (boosterPhase === 'tilt' || boosterPhase === 'tearing') && (
              <div
                ref={tearZoneRef}
                className="absolute inset-0"
                style={{
                  touchAction: 'none',
                  cursor: isCoarsePointer || touchUi ? 'grab' : 'none',
                  zIndex: 50,
                }}
                onPointerDown={startTear}
                onPointerMove={moveTear}
                onPointerUp={endTear}
                onPointerCancel={cancelTear}
                onClick={oneClickRip || touchUi ? assistRipClick : undefined}
              >
                {boosterPhase === 'tilt' && tearProgress < 5 && (
                  <>
                    <div
                      className="absolute left-1 right-1 rounded-sm bg-black/50"
                      style={{ top: PACK_TEAR_SEAM_TOP, height: 14, transform: 'translateY(-50%)' }}
                    />
                    <div
                      className="tear-rip-guide absolute left-3 right-3 rounded-full"
                      style={{
                        top: PACK_TEAR_SEAM_TOP,
                        height: 4,
                        transform: 'translateY(-50%)',
                        background:
                          'repeating-linear-gradient(90deg, #23e6ff 0 12px, #ffffff 12px 16px, transparent 16px 24px)',
                      }}
                    />
                  </>
                )}
                <svg
                  viewBox="0 0 210 56"
                  className="pointer-events-none absolute left-0 right-0 top-0 h-[18%] min-h-[44px] w-full"
                  preserveAspectRatio="none"
                >
                  <defs>
                    <filter id="tearGlowPOF">
                      <feGaussianBlur stdDeviation="2.5" result="b" />
                      <feMerge>
                        <feMergeNode in="b" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>
                  <path
                    d={tearLinePath}
                    fill="none"
                    stroke={tearLineColor}
                    strokeWidth={tearProgress > 50 ? 6 : 4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#tearGlowPOF)"
                  />
                </svg>
              </div>
            )}

            {/* Particles overlay */}
            {phase === 'booster' && (
              <div
                className="absolute left-0 right-0 pointer-events-none"
                style={{ top: PACK_TEAR_SEAM_TOP, height: 0, overflow: 'visible', zIndex: 60 }}
              >
                {particles.map(p => (
                  <motion.div
                    key={p.id}
                    className="absolute rounded-full"
                    style={{
                      left: p.x,
                      width: p.size,
                      height: p.size,
                      background: p.color,
                      boxShadow: tearProgress > 60 ? `0 0 ${p.size}px ${p.color}` : 'none',
                    }}
                    initial={{ y: 0, opacity: 1, scale: 1 }}
                    animate={{ y: p.dy, x: p.dx, opacity: 0, scale: 0 }}
                    transition={{ duration: 0.7, ease: 'easeOut' }}
                  />
                ))}
              </div>
            )}

            {/* Torn top piece */}
            <AnimatePresence>
              {phase === 'booster' && (boosterPhase === 'torn' || boosterPhase === 'glow') && (
                <motion.div
                  className="absolute top-0 left-0 right-0 z-30 overflow-hidden rounded-t-[14px]"
                  style={{ height: '10%', transformOrigin: '30% bottom' }}
                  initial={{ rotateX: 0, rotateZ: 0, x: 0, y: 0, opacity: 1 }}
                  animate={{
                    rotateX: [0, 40, 90, 120],
                    rotateZ: [0, -5, -15, -28],
                    x: [0, -10, -40, -90],
                    y: [0, -15, -60, -140],
                    opacity: [1, 1, 0.6, 0],
                  }}
                  transition={{
                    duration: 1.3,
                    ease: [0.23, 1, 0.32, 1],
                    times: [0, 0.25, 0.6, 1],
                  }}
                >
                  <div
                    className="h-full w-full"
                    style={{ background: 'linear-gradient(180deg, #ff6ec4 0%, #ff2ea6 50%, #2a1458 100%)' }}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Inner glow after tear */}
            <AnimatePresence>
              {phase === 'booster' && boosterPhase === 'glow' && (
                <motion.div
                  className="absolute left-[10%] right-[10%] rounded-full pointer-events-none"
                  style={{
                    top: '18%',
                    height: '25%',
                    zIndex: 5,
                    background: `radial-gradient(ellipse, ${RARITY_COLORS[packFxTier].glow}, transparent)`,
                    filter: 'blur(12px)',
                  }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0.8, 0.5, 1, 0.6] }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Screen flash on glow phase */}
      <AnimatePresence>
        {phase === 'booster' && boosterPhase === 'glow' && (
          <motion.div
            className="fixed inset-0 pointer-events-none z-40"
            style={{ background: `radial-gradient(circle, ${RARITY_COLORS[packFxTier].glow}, transparent 70%)` }}
            initial={{ opacity: 0.8 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.8 }}
          />
        )}
      </AnimatePresence>

      {/* Hint text */}
      {phase === 'booster' && boosterPhase === 'tilt' && (
        <>
          <motion.p
            className="absolute left-0 right-0 top-[max(0.65rem,env(safe-area-inset-top))] z-[100] px-4 text-center text-xs font-bold uppercase tracking-widest text-[#23e6ff] pointer-events-none drop-shadow-[0_0_12px_rgba(35,230,255,0.9)] sm:text-sm"
            animate={{ opacity: [0.55, 1, 0.55] }}
            transition={{ duration: 1.6, repeat: Infinity }}
          >
            {oneClickRip || touchUi ? t('clickOrSwipeTearLine') : t('swipeTearLine')} &rarr;
          </motion.p>
        </>
      )}

      {phase === 'booster' && (boosterPhase === 'tilt' || boosterPhase === 'tearing') && (oneClickRip || touchUi) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                assistRipClick();
              }}
              className="absolute bottom-[max(4.25rem,calc(env(safe-area-inset-bottom)+3.75rem))] left-4 right-4 z-[110] mx-auto min-h-[52px] max-w-xs rounded-xl bg-gradient-to-r from-[#ff2ea6] to-[#8b5cf6] px-8 text-sm font-black uppercase tracking-wider text-white shadow-[0_8px_32px_rgba(255,46,166,0.45)]"
            >
              {t('startRip')}
            </button>
      )}

      {/* ═══ EMERGING CARDS (face-down, fanned) ═══ */}
      <AnimatePresence>
        {(phase === 'emerging' || phase === 'revealing' || phase === 'bestPull') && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            {pulls.map((pull, index) => {
              const fanAngle = getFanAngle(index, pulls.length);
              const isCurrentRevealing = phase === 'revealing' && index === currentCardIndex;
              const isRevealed = phase === 'revealing' && index < currentCardIndex;
              const isBestPull = phase === 'bestPull' && pull.id === bestPullId;
              const isHidden =
                (phase === 'revealing' && index > currentCardIndex) ||
                (phase === 'revealing' && isRevealed) ||
                (phase === 'bestPull' && !isBestPull);

              if (isHidden) return null;
              if (isCurrentRevealing) return null; // Rendered separately below
              if (isBestPull) return null; // Rendered separately below

              // Emerging state: stacked, face-down
              return (
                <motion.div
                  key={pull.id}
                  className="absolute"
                  style={{
                    width: EMERGING_CARD_WIDTH,
                    aspectRatio: '5 / 7',
                    zIndex: index,
                  }}
                  initial={{ y: -300, opacity: 0, rotate: 0, scale: 0.8 }}
                  animate={{
                    y: phase === 'emerging' ? -20 : 0,
                    opacity: phase === 'emerging' ? 1 : 0,
                    rotate: fanAngle,
                    scale: 1,
                  }}
                  transition={{
                    type: 'spring',
                    stiffness: 200,
                    damping: 25,
                    delay: phase === 'emerging' ? index * 0.12 : 0,
                  }}
                >
                  {/* Card back */}
                  <div
                    className="w-full h-full rounded-xl overflow-hidden border-2 border-white/20"
                    style={{
                      background: 'linear-gradient(145deg, #1a1a3e, #0d0d2b)',
                    }}
                  >
                    {cardBackUrl ? (
                      <div className="relative w-full h-full">
                        <CardBackImage src={cardBackUrl} alt={t('cardBack')} />
                      </div>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <div className="w-16 h-16 rounded-full border-2 border-white/10 flex items-center justify-center">
                          <span className="text-white/20 text-2xl font-bold">PA</span>
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </AnimatePresence>

      {/* ═══ REVEALING — Current card in center ═══ */}
      <AnimatePresence mode="wait">
        {phase === 'revealing' && currentPull && currentCard && (
          <motion.div
            key={`reveal-${currentCardIndex}`}
            className="absolute flex max-h-[calc(100dvh-5.5rem)] flex-col items-center px-3 pt-12"
            style={{ zIndex: 100 }}
            initial={{ scale: 0.7, opacity: 0, y: 40 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.5, opacity: 0, y: -30 }}
            transition={{ type: 'spring', stiffness: 200, damping: 25 }}
          >
            {/* Rarity buildup glow behind card */}
            {buildupActive && !buildupDone && currentTier !== 'common' && (
              <motion.div
                className="absolute rounded-full pointer-events-none"
                style={{
                  width: 300,
                  height: 400,
                  background: `radial-gradient(ellipse, ${currentColors.glow}, transparent 70%)`,
                  filter: 'blur(30px)',
                  zIndex: -1,
                }}
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: [0, 0.6, 0.8, 1], scale: [0.5, 0.8, 1, 1.1] }}
                transition={{ duration: RARITY_BUILDUP_MS[currentTier] / 1000, ease: 'easeOut' }}
              />
            )}

            {/* Legendary screen dim */}
            {buildupActive && !buildupDone && currentTier === 'legendary' && (
              <motion.div
                className="fixed inset-0 pointer-events-none"
                style={{ background: 'rgba(0,0,0,0.6)', zIndex: -2 }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 1 }}
              />
            )}

            {/* Epic / Legendary buildup particles */}
            {buildupActive && !buildupDone && (currentTier === 'epic' || currentTier === 'legendary') && (
              <>
                {buildupParticleData.map((pd, i) => (
                  <motion.div
                    key={`bp-${i}`}
                    className="absolute rounded-full pointer-events-none"
                    style={{
                      width: pd.width,
                      height: pd.height,
                      background: currentColors.particle,
                      boxShadow: `0 0 6px ${currentColors.particle}`,
                      zIndex: -1,
                    }}
                    initial={{
                      x: pd.initialX,
                      y: pd.initialY,
                      opacity: 0,
                      scale: 0,
                    }}
                    animate={{
                      x: pd.animateX,
                      y: pd.animateY,
                      opacity: [0, 1, 1, 0.5],
                      scale: [0, 1.5, 1, 0.5],
                    }}
                    transition={{
                      duration: RARITY_BUILDUP_MS[currentTier] / 1000,
                      delay: i * 0.05,
                      ease: 'easeInOut',
                    }}
                  />
                ))}
              </>
            )}

            {/* Flipping card. Phones and Safari get a flat reveal: 3D flips paint blank or upside down there. */}
            <div
              className="max-w-full"
              style={{ width: REVEAL_CARD_WIDTH, perspective: safeCardFlip ? undefined : 1000, aspectRatio: '5 / 7' }}
            >
              {safeCardFlip ? (
                <div className="relative h-full w-full">
                  {!cardFlipped ? (
                    <div
                      className="absolute inset-0 overflow-hidden rounded-xl border-2 border-white/20"
                      style={{ background: 'linear-gradient(145deg, #1a1a3e, #0d0d2b)' }}
                    >
                      {cardBackUrl ? (
                        <CardBackImage src={cardBackUrl} alt={t('cardBack')} />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <span className="text-3xl font-bold text-white/20">PA</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <motion.div
                      className="absolute inset-0 overflow-hidden rounded-xl"
                      initial={{ opacity: 0.35, scaleX: 0.08 }}
                      animate={{ opacity: 1, scaleX: 1 }}
                      transition={{ duration: 0.28, ease: 'easeOut' }}
                      style={{
                        boxShadow: `0 0 20px ${currentColors.glow}, 0 0 40px ${currentColors.glow}`,
                        border: `2px solid ${currentColors.border}`,
                      }}
                    >
                      <CardFaceImage src={currentCard.imageUrlGatherer} alt={currentCard.name || ''} />
                    </motion.div>
                  )}
                </div>
              ) : (
              <motion.div
                className="relative w-full h-full"
                style={{ transformStyle: 'preserve-3d' }}
                animate={{ rotateY: cardFlipped ? 180 : 0 }}
                transition={{ type: 'spring', stiffness: 200, damping: 25 }}
              >
                {/* Card FRONT (back of card — visible when not flipped) */}
                <div
                  className="absolute inset-0 rounded-xl overflow-hidden border-2 border-white/20"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    background: 'linear-gradient(145deg, #1a1a3e, #0d0d2b)',
                  }}
                >
                  {cardBackUrl ? (
                    <div className="relative w-full h-full">
                      <CardBackImage src={cardBackUrl} alt={t('cardBack')} />
                    </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <div className="w-20 h-20 rounded-full border-2 border-white/10 flex items-center justify-center">
                        <span className="text-white/20 text-3xl font-bold">PA</span>
                      </div>
                    </div>
                  )}

                  {/* Buildup glow on card edge */}
                  {buildupActive && currentTier !== 'common' && (
                    <motion.div
                      className="absolute inset-0 rounded-xl pointer-events-none"
                      style={{
                        boxShadow: `inset 0 0 30px ${currentColors.glow}, 0 0 20px ${currentColors.glow}`,
                      }}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: RARITY_BUILDUP_MS[currentTier] / 1000 }}
                    />
                  )}
                </div>

                {/* Card BACK (card image — visible when flipped) */}
                <div
                  className="absolute inset-0 rounded-xl overflow-hidden"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                  }}
                >
                  <div className="relative w-full h-full">
                    <CardFaceImage src={currentCard.imageUrlGatherer} alt={currentCard.name || ''} />
                  </div>
                  {/* Rarity glow border */}
                  <div
                    className="absolute inset-0 rounded-xl pointer-events-none"
                    style={{
                      boxShadow: `0 0 20px ${currentColors.glow}, 0 0 40px ${currentColors.glow}`,
                      border: `2px solid ${currentColors.border}`,
                    }}
                  />
                </div>
              </motion.div>
              )}
            </div>

            {/* Card info — slides in after flip */}
            <AnimatePresence>
              {infoVisible && (
                <motion.div
                  className="mt-4 flex flex-col items-center gap-1"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 25 }}
                >
                  <span className="text-white font-bold text-lg text-center max-w-[260px] truncate">
                    {currentCard.name}
                  </span>
                  <span
                    className={`text-xs font-semibold uppercase tracking-wider ${currentColors.text}`}
                  >
                    {currentCard.rarity}
                  </span>
                  <span className="flex items-center gap-1 text-amber-400 text-sm font-medium mt-1">
                    <Coins className="w-4 h-4" />
                    {formatCoinValue(currentCard.coinValue)}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Counter sits above the card, clear of the skip button on small phones. */}
            <div className="order-first mb-3 text-center text-sm font-medium text-white/50">
              {t('cardOf', { current: currentCardIndex + 1, total: pulls.length })}
            </div>

            {/* Tap hint */}
            {infoVisible && (
              <motion.p
                className="absolute -bottom-10 max-w-[min(280px,calc(100vw-2rem))] px-2 text-center text-xs text-white/45"
                animate={{ opacity: [0.3, 0.6, 0.3] }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                {t('tapToContinue')}
              </motion.p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ═══ BEST PULL SHOWCASE ═══ */}
      <AnimatePresence>
        {phase === 'bestPull' && bestPull?.card && (
          <motion.div
            className="absolute flex flex-col items-center"
            style={{ zIndex: 100 }}
            initial={{ scale: 0.3, opacity: 0 }}
            animate={{ scale: 1.2, opacity: 1 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 150, damping: 20 }}
          >
            {/* Max rarity glow */}
            <motion.div
              className="absolute rounded-full pointer-events-none"
              style={{
                width: 400,
                height: 500,
                background: `radial-gradient(ellipse, ${bestColors.glow}, transparent 60%)`,
                filter: 'blur(40px)',
                zIndex: -1,
              }}
              animate={{ opacity: [0.5, 1, 0.7, 1], scale: [0.9, 1.1, 0.95, 1.05] }}
              transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            />

            {/* Orbiting particles */}
            {orbitParticleData.map((pd, i) => {
              const angle = (i / 16) * Math.PI * 2;
              return (
                <motion.div
                  key={`best-p-${i}`}
                  className="absolute rounded-full pointer-events-none"
                  style={{
                    width: pd.width,
                    height: pd.height,
                    background: bestColors.particle,
                    boxShadow: `0 0 8px ${bestColors.particle}`,
                    zIndex: -1,
                  }}
                  animate={{
                    x: [
                      Math.cos(angle) * pd.radius,
                      Math.cos(angle + Math.PI) * pd.radius,
                      Math.cos(angle + Math.PI * 2) * pd.radius,
                    ],
                    y: [
                      Math.sin(angle) * pd.radius,
                      Math.sin(angle + Math.PI) * pd.radius,
                      Math.sin(angle + Math.PI * 2) * pd.radius,
                    ],
                    opacity: [0.5, 1, 0.5],
                  }}
                  transition={{
                    duration: pd.duration,
                    repeat: Infinity,
                    ease: 'linear',
                    delay: i * 0.1,
                  }}
                />
              );
            })}

            {/* Label */}
            <motion.div
              className="mb-4"
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.3 }}
            >
              <span
                className={`text-2xl font-black uppercase tracking-widest ${bestColors.text}`}
                style={{ textShadow: `0 0 20px ${bestColors.glow}` }}
              >
                {t('yourBestPull')}
              </span>
            </motion.div>

            {/* Card */}
            <div
              className="max-w-full overflow-hidden rounded-xl"
              style={{
                width: REVEAL_CARD_WIDTH,
                aspectRatio: '5 / 7',
                boxShadow: `0 0 30px ${bestColors.glow}, 0 0 60px ${bestColors.glow}`,
                border: `3px solid ${bestColors.border}`,
              }}
            >
              <div className="relative w-full h-full">
                <CardFaceImage
                  src={bestPull.card.imageUrlGatherer}
                  alt={bestPull.card.name || 'Best pull'}
                />
              </div>
            </div>

            {/* Info */}
            <motion.div
              className="mt-4 flex flex-col items-center gap-1"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
            >
              <span className="text-white font-bold text-xl">
                {bestPull.card.name}
              </span>
              <span className={`text-sm font-semibold uppercase tracking-wider ${bestColors.text}`}>
                {bestPull.card.rarity}
              </span>
              <span className="flex items-center gap-1 text-amber-400 text-base font-medium mt-1">
                <Coins className="w-5 h-5" />
                {formatCoinValue(bestPull.card.coinValue)}
              </span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ═══ SKIP BUTTON ═══ */}
      <motion.button
        type="button"
        className={`touch-target absolute z-[110] min-h-[44px] rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white/70 active:bg-white/15 ${
          phase === 'booster'
            ? 'bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))]'
            : 'top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))]'
        }`}
        style={{ cursor: isCoarsePointer ? 'pointer' : 'none' }}
        onClick={(e) => {
          e.stopPropagation();
          onSkip();
        }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1 }}
      >
        {t('skip')}
      </motion.button>

      {/* ═══ CUSTOM NEON CURSOR (desktop / fine pointer only) ═══ */}
      {!isCoarsePointer && (
        <motion.div
          className="pointer-events-none"
          style={{
            position: 'fixed',
            left: cursorX,
            top: cursorY,
            zIndex: 10000,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <motion.div
            className="rounded-full border-2"
            animate={{
              width: cursorPressed ? 32 : 22,
              height: cursorPressed ? 32 : 22,
              borderColor: cursorPressed ? '#ff2ea6' : 'rgba(255,46,166,0.5)',
              backgroundColor: cursorPressed ? 'rgba(255,46,166,0.15)' : 'rgba(255,46,166,0)',
              boxShadow: cursorPressed
                ? '0 0 15px rgba(255,46,166,0.4), 0 0 30px rgba(255,46,166,0.2)'
                : '0 0 8px rgba(255,46,166,0.2)',
            }}
            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
          />
        </motion.div>
      )}
    </div>
  );

  if (typeof document === 'undefined') return overlay;
  return createPortal(overlay, document.body);
}
