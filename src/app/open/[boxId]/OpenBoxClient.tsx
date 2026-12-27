'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useToast } from '@/components/ui/use-toast';
import { useTranslations } from 'next-intl';
import { Coins, Package, ArrowLeft, Layers, Zap, Square, X } from 'lucide-react';
import { InfoTooltip } from '@/components/InfoTooltip';
import Image from 'next/image';
import Link from 'next/link';
import { emitCoinBalanceUpdate } from '@/lib/coin-events';
import { PackOpeningFlow } from '@/components/PackOpeningFlow';
import { FairSeedPanel } from '@/components/FairSeedPanel';
import type { FairProof } from '@/lib/fair-check';
import { resolveBoosterHeroImage } from '@/components/NeonForgeBoosterPack';
import { CardFaceImage } from '@/components/CardFaceImage';
import { getChaseCardFromPool, type OpenBoxData } from '@/lib/get-box-for-open';
import { resolveCardBackSrc } from '@/lib/card-back';
import { drawDemoCard } from '@/lib/demo-draw';
import {
  normalizePullsForOpening,
  pickBestPullId,
  type OpeningPull,
} from '@/lib/pack-opening-pulls';

const POOL_IMAGE_EAGER_COUNT = 14;

type BoxCard = {
  id: string;
  name: string;
  imageUrlGatherer: string;
  imageUrlScryfall?: string | null;
  coinValue: number;
  pullRate: number;
  rarity: string;
};

// Rarity tier definitions
type RarityTier = {
  border: string;
  shadow: string;
  bg: string;
  text: string;
  animation: string;
  lindwurm: string;
  glowColor: string;
  particleColor: string;
};

const COMMON_TIER: RarityTier = {
  border: 'border-gray-400',
  shadow: '',
  bg: 'bg-gray-400/20',
  text: 'text-gray-300',
  animation: '',
  lindwurm: 'lindwurm-common',
  glowColor: 'rgba(156, 163, 175, 0.6)',
  particleColor: '#9ca3af',
};

const UNCOMMON_TIER: RarityTier = {
  border: 'border-[#E879F9]',
  shadow: '',
  bg: 'bg-[#ff2ea6]/20',
  text: 'text-[#E879F9]',
  animation: '',
  lindwurm: 'lindwurm-uncommon',
  glowColor: 'rgba(74, 222, 128, 0.8)',
  particleColor: '#4ade80',
};

const RARE_TIER: RarityTier = {
  border: 'border-blue-400',
  shadow: '',
  bg: 'bg-blue-500/20',
  text: 'text-blue-400',
  animation: '',
  lindwurm: 'lindwurm-rare',
  glowColor: 'rgba(96, 165, 250, 0.9)',
  particleColor: '#60a5fa',
};

const EPIC_TIER: RarityTier = {
  border: 'border-purple-400',
  shadow: '',
  bg: 'bg-purple-500/20',
  text: 'text-purple-400',
  animation: '',
  lindwurm: 'lindwurm-epic',
  glowColor: 'rgba(192, 132, 252, 1)',
  particleColor: '#c084fc',
};

const LEGENDARY_TIER: RarityTier = {
  border: 'border-amber-400',
  shadow: '',
  bg: 'bg-amber-500/25',
  text: 'text-amber-400',
  animation: '',
  lindwurm: 'lindwurm-legendary',
  glowColor: 'rgba(251, 191, 36, 1)',
  particleColor: '#fbbf24',
};

// Rarity glow configuration - Maps ALL card game rarity formats
const RARITY_GLOW_CONFIG: Record<string, RarityTier> = {
  // === COMMON TIER ===
  'common': COMMON_TIER,
  'c': COMMON_TIER,
  
  // === UNCOMMON TIER ===
  'uncommon': UNCOMMON_TIER,
  'uc': UNCOMMON_TIER,
  'u': UNCOMMON_TIER,
  
  // === RARE TIER ===
  'rare': RARE_TIER,
  'r': RARE_TIER,
  'holo rare': RARE_TIER,
  'holo': RARE_TIER,
  'promo': RARE_TIER,
  'p': RARE_TIER,
  
  // === SUPER RARE / EPIC TIER ===
  'super rare': EPIC_TIER,
  'sr': EPIC_TIER,
  'epic': EPIC_TIER,
  'ultra rare': EPIC_TIER,
  'ultra': EPIC_TIER,
  'double rare': EPIC_TIER,
  'rr': EPIC_TIER,
  'leader': EPIC_TIER,
  'l': EPIC_TIER,
  'special': EPIC_TIER,
  'sp': EPIC_TIER,
  'illustration rare': EPIC_TIER,
  'ir': EPIC_TIER,
  'full art': EPIC_TIER,
  'fa': EPIC_TIER,
  'v': EPIC_TIER,
  'vstar': EPIC_TIER,
  'vmax': EPIC_TIER,
  'ex': EPIC_TIER,
  'gx': EPIC_TIER,
  
  // === LEGENDARY / MYTHIC TIER ===
  'legendary': LEGENDARY_TIER,
  'mythic': LEGENDARY_TIER,
  'mythic rare': LEGENDARY_TIER,
  'secret': LEGENDARY_TIER,
  'secret rare': LEGENDARY_TIER,
  'sec': LEGENDARY_TIER,
  'ssr': LEGENDARY_TIER,
  'ur': LEGENDARY_TIER,
  'alt art': LEGENDARY_TIER,
  'alternate art': LEGENDARY_TIER,
  'aa': LEGENDARY_TIER,
  'spr': LEGENDARY_TIER,  
  'special art rare': LEGENDARY_TIER,
  'sar': LEGENDARY_TIER,
  'art rare': LEGENDARY_TIER,
  'ar': LEGENDARY_TIER,
  'trainer gallery': LEGENDARY_TIER,
  'tg': LEGENDARY_TIER,
  'gold': LEGENDARY_TIER,
  'hyper rare': LEGENDARY_TIER,
  'hr': LEGENDARY_TIER,
  'chase': LEGENDARY_TIER,
  'manga': LEGENDARY_TIER,
  'comic': LEGENDARY_TIER,
};

// Get rarity glow config with smart fallback
const getRarityGlow = (rarity: string | undefined): RarityTier => {
  if (!rarity) return COMMON_TIER;
  
  const key = rarity.toLowerCase().trim();
  
  // Direct match
  if (RARITY_GLOW_CONFIG[key]) {
    return RARITY_GLOW_CONFIG[key];
  }
  
  // Partial match - check if any config key is contained in the rarity string
  for (const configKey of Object.keys(RARITY_GLOW_CONFIG)) {
    if (key.includes(configKey) || configKey.includes(key)) {
      return RARITY_GLOW_CONFIG[configKey];
    }
  }
  
  // Fallback to common
  return COMMON_TIER;
};

type Box = OpenBoxData & { cards: BoxCard[] };

type OpenBoxClientProps = {
  initialBox: OpenBoxData;
  initialUserCoins?: number | null;
};

function CardBack({ url }: { url?: string | null }) {
  const [useFallback, setUseFallback] = useState(false);
  const src = resolveCardBackSrc(url);

  if (!useFallback) {
    return (
      <div className="absolute inset-0 rounded-xl overflow-hidden border border-[rgba(255,46,166,0.15)]">
        <Image
          src={src}
          alt="Card back"
          fill
          className="object-cover"
          unoptimized
          onError={() => setUseFallback(true)}
        />
      </div>
    );
  }
  return (
    <div
      className="absolute inset-0 rounded-xl overflow-hidden border border-[rgba(255,46,166,0.15)]"
      style={{ background: 'linear-gradient(135deg, #1e3a5f 0%, #0f172a 50%, #1e3a5f 100%)' }}
    >
      <div className="absolute inset-2 rounded-lg border border-[rgba(255,46,166,0.15)] flex items-center justify-center">
        <div className="w-10 h-10 rounded-md border border-[rgba(255,46,166,0.1)] flex items-center justify-center">
          <Package className="w-4 h-4 text-[rgba(255,46,166,0.4)]" />
        </div>
      </div>
    </div>
  );
}

// Pre-defined spark positions (deterministic to avoid hydration issues)
const EPIC_SPARKS = [
  { x:  8, y: 12, size: 3, delay: 0.0, dur: 1.3 },
  { x: 88, y: 18, size: 2, delay: 0.6, dur: 1.0 },
  { x: 50, y:  5, size: 4, delay: 1.0, dur: 1.5 },
  { x: 12, y: 82, size: 2, delay: 0.3, dur: 1.2 },
  { x: 87, y: 78, size: 3, delay: 0.8, dur: 1.0 },
  { x: 28, y: 94, size: 2, delay: 1.2, dur: 1.4 },
  { x: 72, y: 90, size: 3, delay: 0.15,dur: 1.6 },
  { x: 94, y: 48, size: 2, delay: 0.5, dur: 0.9 },
];
const LEGENDARY_SPARKS = [
  ...EPIC_SPARKS,
  { x:  3, y: 42, size: 4, delay: 0.4, dur: 1.3 },
  { x: 97, y: 35, size: 3, delay: 0.9, dur: 1.1 },
  { x: 20, y:  3, size: 3, delay: 1.4, dur: 1.7 },
  { x: 75, y:  2, size: 4, delay: 0.05,dur: 1.2 },
  { x: 42, y: 97, size: 2, delay: 1.6, dur: 0.8 },
  { x: 62, y: 96, size: 3, delay: 0.35,dur: 1.4 },
  { x:  1, y: 65, size: 3, delay: 1.1, dur: 1.2 },
  { x: 48, y: 50, size: 2, delay: 0.7, dur: 1.0 },
];

function getRarityEffects(lindwurm: string) {
  switch (lindwurm) {
    case 'lindwurm-legendary': return { glowClass: 'rarity-glow-legendary', sparks: LEGENDARY_SPARKS, shimmerDur: '1.8s' };
    case 'lindwurm-epic':      return { glowClass: 'rarity-glow-epic',      sparks: EPIC_SPARKS,      shimmerDur: '2.5s' };
    case 'lindwurm-rare':      return { glowClass: 'rarity-glow-rare',      sparks: null,             shimmerDur: '3.5s' };
    case 'lindwurm-uncommon':  return { glowClass: 'rarity-glow-uncommon',  sparks: null,             shimmerDur: null };
    default:                   return { glowClass: '',                       sparks: null,             shimmerDur: null };
  }
}

export function OpenBoxClient({ initialBox, initialUserCoins = null }: OpenBoxClientProps) {
  const t = useTranslations('open');
  const router = useRouter();
  const { status: sessionStatus } = useSession();
  const { addToast } = useToast();

  const redirectToLogin = () => {
    const callbackUrl = `${window.location.pathname}${window.location.search}`;
    router.push(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  };

  const requestOpenConfirm = () => {
    if (sessionStatus === 'loading') return;
    if (sessionStatus === 'unauthenticated') {
      redirectToLogin();
      return;
    }
    setDigitalWithdrawalConsent(false);
    setConsentNeeded(false);
    setShowConfirm(true);
  };

  const requestAutoConfirm = () => {
    if (sessionStatus === 'loading') return;
    if (sessionStatus === 'unauthenticated') {
      redirectToLogin();
      return;
    }
    setDigitalWithdrawalConsent(false);
    setShowAutoConfirm(true);
  };
  const [box, setBox] = useState<Box>(initialBox);
  const chaseCard = useMemo(() => getChaseCardFromPool(box.cards), [box.cards]);
  const sealedChaseImageUrl = useMemo(
    () => resolveBoosterHeroImage(chaseCard, box.imageUrl),
    [chaseCard, box.imageUrl],
  );
  // The DB holds a filename (or null for the default back) — the opening flow needs a real src.
  const cardBackSrc = resolveCardBackSrc(box?.cardBackUrl);
  useEffect(() => {
    // Warm the cache so the back is already there when the face-down cards emerge.
    const img = new window.Image();
    img.src = cardBackSrc;
  }, [cardBackSrc]);
  const [opening, setOpening] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [pulls, setPulls] = useState<any[]>([]);
  const [fairProofs, setFairProofs] = useState<FairProof[]>([]);
  const [userCoins, setUserCoins] = useState<number | null>(initialUserCoins);
  const [openedCardIds, setOpenedCardIds] = useState<Set<string>>(new Set());
  const [featuredPullId, setFeaturedPullId] = useState<string | null>(null);
  const [featuredCardId, setFeaturedCardId] = useState<string | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [digitalWithdrawalConsent, setDigitalWithdrawalConsent] = useState(false);
  const [consentNeeded, setConsentNeeded] = useState(false);
  // Auto-open
  const [autoMaxCoins, setAutoMaxCoins] = useState('');
  const [isAutoOpening, setIsAutoOpening] = useState(false);
  const [autoBoxesOpened, setAutoBoxesOpened] = useState(0);
  const [autoCoinsSpent, setAutoCoinsSpent] = useState(0);
  const [showAutoConfirm, setShowAutoConfirm] = useState(false);
  const autoStopRef = useRef(false);
  // Deck animation
  const [deckPhase, setDeckPhase] = useState<'idle'|'opening'|'summary'>('idle');
  const revealTimeoutsRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const pendingPullsRef = useRef<any[]>([]);
  const [activeOpeningPulls, setActiveOpeningPulls] = useState<OpeningPull[] | null>(null);

  const finishPackOpening = useCallback(() => {
    const allPulls =
      pendingPullsRef.current.length > 0
        ? pendingPullsRef.current
        : [];
    setPulls(allPulls);
    setOpenedCardIds(
      new Set(allPulls.map((p) => p.card?.id).filter(Boolean) as string[]),
    );
    setOpening(false);
    setActiveOpeningPulls(null);
    pendingPullsRef.current = [];
    setDeckPhase('summary');
  }, []);
  const [zoomedCard, setZoomedCard] = useState<BoxCard | null>(null);
  const [cardSearch, setCardSearch] = useState('');
  const [isDemoOpen, setIsDemoOpen] = useState(false);
  const visibleCards = useMemo(() => {
    const query = cardSearch.trim().toLowerCase();
    const cards = box.cards ?? [];
    if (!query) return cards;
    return cards.filter((card) =>
      card.name.toLowerCase().includes(query) || (card.rarity || '').toLowerCase().includes(query),
    );
  }, [box.cards, cardSearch]);

  const clearRevealTimeouts = () => {
    revealTimeoutsRef.current.forEach((timeoutId) => clearTimeout(timeoutId));
    revealTimeoutsRef.current = [];
    setDeckPhase('idle');
  };

  const handleSkip = () => {
    const allPulls = pendingPullsRef.current;
    if (allPulls.length === 0) return;
    revealTimeoutsRef.current.forEach(clearTimeout);
    revealTimeoutsRef.current = [];
    setPulls(allPulls);
    setOpenedCardIds(new Set(allPulls.map((p: any) => p.card?.id).filter(Boolean)));
    setOpening(false);
    setDeckPhase('summary');
  };

  useEffect(() => {
    setBox(initialBox);
  }, [initialBox]);

  useEffect(() => {
    if (initialUserCoins !== null && initialUserCoins !== undefined) {
      return;
    }
    fetch('/api/user/coins')
      .then((res) => res.json())
      .then((data) => {
        if (data.coins !== undefined) {
          setUserCoins(data.coins);
        }
      })
      .catch(console.error);
  }, [initialUserCoins]);

  useEffect(() => {
    return () => clearRevealTimeouts();
  }, []);

  const openLockedPack = async (boxId: string, batchSize: number) => {
    const commitRes = await fetch('/api/packs/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boxId }),
    });
    const commit = await commitRes.json();
    if (!commitRes.ok) {
      return { ok: false as const, status: commitRes.status, error: commit.error as string | undefined, data: null };
    }
    const res = await fetch('/api/packs/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        boxId,
        quantity: batchSize,
        openId: commit.openId,
        digitalWithdrawalConsent: true as const,
      }),
    });
    const data = await res.json();
    return { ok: res.ok, status: res.status, error: data.error as string | undefined, data };
  };

  const handleOpen = async () => {
    if (!box || opening) return;

    if (sessionStatus === 'loading') return;
    if (sessionStatus === 'unauthenticated') {
      setOpening(false);
      redirectToLogin();
      return;
    }

    const totalCost = box.price * quantity;
    if (userCoins !== null && userCoins < totalCost) {
      addToast({
        title: t('insufficientCoins'),
        description: t('insufficientCoinsDesc', { needed: totalCost.toFixed(2), balance: userCoins.toFixed(2) }),
        variant: 'destructive',
      });
      return;
    }

    clearRevealTimeouts();
    setOpening(true);
    setIsDemoOpen(false);
    setOpenedCardIds(new Set());
    setPulls([]);
    setFairProofs([]);
    setActiveOpeningPulls(null);
    pendingPullsRef.current = [];
    setFeaturedPullId(null);
    setFeaturedCardId(null);

    try {
      const opened = await openLockedPack(box.id, quantity);
      if (!opened.ok || !opened.data) {
        if (opened.status === 401) {
          setDeckPhase('idle');
          setOpening(false);
          redirectToLogin();
          return;
        }
        addToast({
          title: 'Error',
          description: opened.error || t('failedToOpen'),
          variant: 'destructive',
        });
        setDeckPhase('idle');
        setOpening(false);
        return;
      }
      const data = opened.data;

      const pullsData = data.pulls || [];
      pendingPullsRef.current = pullsData;
      setFairProofs(data.fairness ? [data.fairness] : []);

      const animatablePulls = normalizePullsForOpening(pullsData);
      const bestId = pickBestPullId(animatablePulls);
      const bestCardId =
        bestId != null
          ? animatablePulls.find((p) => p.id === bestId)?.card.id ?? null
          : null;

      setFeaturedPullId(bestId);
      setFeaturedCardId(bestCardId);
      setUserCoins(data.remainingCoins);
      emitCoinBalanceUpdate({ balance: data.remainingCoins });

      if (pullsData.length === 0) {
        setDeckPhase('idle');
        setOpening(false);
        addToast({ title: 'Success', description: t('openedPacks', { count: quantity }) });
        return;
      }

      if (animatablePulls.length === 0) {
        finishPackOpening();
        addToast({
          title: 'Success',
          description: t('openedPacks', { count: quantity }),
        });
        return;
      }

      setDeckPhase('opening');
      setActiveOpeningPulls(animatablePulls);
    } catch (error) {
      console.error('Error opening box:', error);
      clearRevealTimeouts();
      setDeckPhase('idle');
      setOpening(false);
      addToast({ title: 'Error', description: t('failedToOpen'), variant: 'destructive' });
    }
  };

  const handleDemoOpen = () => {
    if (!box || opening || box.cards.length === 0) return;
    clearRevealTimeouts();
    setOpening(true);
    setIsDemoOpen(true);
    setOpenedCardIds(new Set());
    setPulls([]);
    setFairProofs([]);
    setActiveOpeningPulls(null);
    pendingPullsRef.current = [];
    setFeaturedPullId(null);
    setFeaturedCardId(null);

    const count = Math.max(1, box.cardsPerPack || 1);
    const drawn = Array.from({ length: count }, (_, index) => {
      const card = drawDemoCard(box.cards);
      return {
        id: `demo-${index}-${card.id}`,
        card: {
          id: card.id,
          name: card.name,
          imageUrlGatherer: card.imageUrlGatherer || card.imageUrlScryfall || '',
          imageUrlScryfall: card.imageUrlScryfall,
          coinValue: card.coinValue,
          rarity: card.rarity,
        },
      };
    });
    pendingPullsRef.current = drawn;
    const animatablePulls = normalizePullsForOpening(drawn);
    const bestId = pickBestPullId(animatablePulls);
    const bestCardId =
      bestId != null
        ? animatablePulls.find((pull) => pull.id === bestId)?.card.id ?? null
        : null;
    setFeaturedPullId(bestId);
    setFeaturedCardId(bestCardId);

    if (animatablePulls.length === 0) {
      finishPackOpening();
      return;
    }
    setDeckPhase('opening');
    setActiveOpeningPulls(animatablePulls);
  };

  const handleAutoOpen = async () => {
    if (!box) return;
    if (sessionStatus === 'loading') return;
    if (sessionStatus === 'unauthenticated') {
      redirectToLogin();
      return;
    }
    autoStopRef.current = false;
    setIsAutoOpening(true);
    setAutoBoxesOpened(0);
    setAutoCoinsSpent(0);

    const limit = autoMaxCoins !== '' ? parseFloat(autoMaxCoins) : Infinity;
    let coinsLeft = userCoins ?? 0;
    let totalSpent = 0;
    let boxesOpened = 0;
    const sessionPulls: any[] = [];
    const sessionProofs: FairProof[] = [];

    try {
      while (!autoStopRef.current) {
        const boxCost = box.price;
        if (coinsLeft < boxCost) break;
        if (totalSpent + boxCost > limit) break;

        // Use the largest batch that fits within budget and limit
        const remainingBudget = Math.min(coinsLeft, limit - totalSpent);
        const batchSize = Math.min(4, Math.floor(remainingBudget / boxCost));
        if (batchSize === 0) break;

        const opened = await openLockedPack(box.id, batchSize);
        if (!opened.ok || !opened.data) {
          if (opened.status === 429) {
            await new Promise<void>(r => setTimeout(r, 5000));
            continue;
          }
          if (opened.status === 401) {
            redirectToLogin();
            break;
          }
          addToast({ title: 'Error', description: opened.error || t('failedToOpen'), variant: 'destructive' });
          break;
        }
        const data = opened.data;

        const batchCost = boxCost * batchSize;
        coinsLeft = data.remainingCoins;
        totalSpent += batchCost;
        boxesOpened += batchSize;
        sessionPulls.push(...(data.pulls || []));
        if (data.fairness) sessionProofs.push(data.fairness);

        setAutoCoinsSpent(totalSpent);
        setAutoBoxesOpened(boxesOpened);
        setUserCoins(coinsLeft);
        emitCoinBalanceUpdate({ balance: coinsLeft });

        // 600ms between requests — stays well under 120/min rate limit
        await new Promise<void>(r => setTimeout(r, 600));
      }
    } finally {
      setIsAutoOpening(false);
      if (sessionPulls.length > 0) {
        setPulls(sessionPulls);
        setFairProofs(sessionProofs);
        setDeckPhase('summary');
      }
    }
  };

  const handleAutoStop = () => { autoStopRef.current = true; };

  if (!box.cards || !Array.isArray(box.cards)) {
    return (
      <div className="min-h-screen font-display">
        <div className="fixed inset-0 bg-grid opacity-30" />
        <div className="relative container py-12">
          <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-12 text-center">
            <Package className="w-16 h-16 text-gray-600 mx-auto mb-4" />
            <p className="text-[#8888aa]">{t('noCards')}</p>
          </div>
        </div>
      </div>
    );
  }

  const totalCost = box.price * quantity;

  const chaseHeroUrl = sealedChaseImageUrl;

  return (
    <div className={`min-h-screen font-display ${deckPhase === 'idle' ? 'pb-28 lg:pb-0' : ''}`}>
      {/* Background Effects */}
      <div className="fixed inset-0 bg-grid opacity-30" />
      <div className="fixed inset-0 radial-gradient" />

      {/* ============ CINEMATIC HERO ============ */}
      <div className="relative w-full overflow-hidden">
        {/* Blurred box image as background */}
        {box.imageUrl && (
          <div className="absolute inset-0 z-0">
            <Image
              src={box.imageUrl}
              alt=""
              fill
              className="object-cover blur-2xl scale-110 opacity-20"
              unoptimized
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#06061a]/60 via-[#06061a]/40 to-[#06061a]" />
          </div>
        )}
        {!box.imageUrl && (
          <div className="absolute inset-0 z-0 bg-gradient-to-b from-[#100d22] to-[#06061a]" />
        )}

        <div className="relative z-10 container px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-6 sm:px-6">
          {/* Back Link */}
          <Link href="/boxes" className="inline-flex items-center gap-2 text-[#8888aa] hover:text-[#f0f0f5] transition-colors mb-8">
            <ArrowLeft className="w-4 h-4" />
            {t('backToBoxes')}
          </Link>

          {/* Hero content: floating box image + title */}
          <div className="flex flex-col items-center text-center">
            {/* Top chase card — full TCG portrait (5:7), not square crop */}
            <div
              className="relative mb-6 w-[min(200px,56vw)] max-w-[200px] animate-float"
              style={{ aspectRatio: '5 / 7' }}
            >
              <div className="absolute inset-0 scale-125 rounded-2xl bg-[#ff2ea6]/20 blur-3xl" />
              <div className="relative h-full w-full min-h-0 overflow-hidden rounded-2xl border border-[rgba(255,255,255,0.15)] bg-[#080612] shadow-2xl">
                {chaseHeroUrl ? (
                  <Image
                    src={chaseHeroUrl}
                    alt={box.name}
                    fill
                    className="object-contain object-center p-1.5"
                    unoptimized
                    priority
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#12123a]">
                    <Package className="h-16 w-16 text-gray-600" />
                  </div>
                )}
              </div>
            </div>

            {/* Box name */}
            <h1 className="mb-3 max-w-xl px-2 text-2xl font-extrabold tracking-tight text-white break-words sm:text-4xl md:text-5xl">
              {box.name}
            </h1>

            {/* Game badge + stats */}
            <div className="mb-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-[#8888aa]">
              <div className="flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-amber-400" />
                <span className="text-[#f0f0f5] font-semibold">{t('coinsPerPack', { price: box.price.toFixed(2) })}</span>
              </div>
              <span className="text-[rgba(255,255,255,0.2)]">·</span>
              <div className="flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#8888aa]" />
                <span>{t('cardsPerPack', { cards: box.cardsPerPack })}</span>
              </div>
            </div>
            {box.description && (
              <p className="text-[#8888aa] text-sm max-w-lg mb-2">{box.description}</p>
            )}
          </div>
        </div>
      </div>

      {/* ============ MAIN CONTENT ============ */}
      <div className="relative container pb-12 -mt-2">
        <div className="max-w-6xl mx-auto">

          {/* Card Pool heading */}
          <h2 className="text-lg font-bold text-[#f0f0f5] mb-2">{t('whatsInPack')} <InfoTooltip infoKey="pack.open.dropRates" /></h2>
          {box.cards.length > 0 && (
            <p className="text-sm text-[#8888aa] mb-3">{box.cards.length === 1 ? t('cardsAvailable', { count: box.cards.length }) : t('cardsAvailablePlural', { count: box.cards.length })}</p>
          )}
          {box.cards.length > 0 && (
            <input
              type="search"
              value={cardSearch}
              onChange={(e) => setCardSearch(e.target.value)}
              placeholder={t('searchCards')}
              className="mb-5 w-full rounded-xl border border-[rgba(255,255,255,0.12)] bg-[#100d22] px-4 py-2.5 text-sm text-white placeholder:text-[#8888aa] transition-colors focus:border-[#23e6ff] focus:outline-none focus:shadow-[0_0_0_3px_rgba(35,230,255,0.12)]"
            />
          )}

          {/* 3-column layout: Cards LEFT | Panel CENTER | Cards RIGHT */}
          {(() => {
            const midpoint = Math.ceil(visibleCards.length / 2);
            const leftCards = visibleCards.slice(0, midpoint);
            const rightCards = visibleCards.slice(midpoint);

            const renderCard = (card: BoxCard, cardIndex: number) => {
              const imagePriority = cardIndex < POOL_IMAGE_EAGER_COUNT;
              const isOpened = openedCardIds.has(card.id);
              const isFeatured = isOpened && featuredCardId === card.id;
              const cardRarityGlow = getRarityGlow(card.rarity);
              return (
                <div
                  key={card.id}
                  onClick={() => setZoomedCard(card)}
                  className={`relative group transition-all duration-300 rounded-2xl p-2 flex flex-col h-full cursor-pointer ${
                    isOpened
                      ? `ring-2 ring-offset-2 ring-offset-[#06061a] z-10 ${isFeatured ? 'scale-[1.02]' : ''} ${cardRarityGlow.border.replace('border-', 'ring-')}`
                      : ''
                  }`}
                  style={{
                    background: 'linear-gradient(145deg, rgba(30, 41, 59, 0.5) 0%, rgba(15, 23, 42, 0.6) 100%)',
                    border: isOpened ? undefined : '1px solid rgba(255, 255, 255, 0.06)',
                  }}
                >
                  <div
                    className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 blur-2xl -z-10"
                    style={{
                      background: `radial-gradient(circle at center, ${cardRarityGlow.glowColor}, transparent 70%)`,
                      transform: 'scale(1.1)',
                    }}
                  />
                  <div
                    className={`relative aspect-[63/88] w-full rounded-xl overflow-hidden border transition-all duration-300 ${
                      isOpened
                        ? `${cardRarityGlow.border} ${isFeatured ? 'scale-105' : 'scale-[1.02]'}`
                        : 'border-white/[0.08] group-hover:border-white/[0.15]'
                    } group-hover:-translate-y-1 group-hover:scale-[1.03]`}
                    style={{
                      boxShadow: `0 0 0 0 ${cardRarityGlow.glowColor.replace('1)', '0)')}`,
                      transition: 'all 0.3s ease, box-shadow 0.3s ease',
                    }}
                    onMouseEnter={(e) => {
                      if (!isOpened) {
                        e.currentTarget.style.boxShadow = `0 0 30px 8px ${cardRarityGlow.glowColor.replace('1)', '0.6)')}, 0 0 60px 15px ${cardRarityGlow.glowColor.replace('1)', '0.3)')}, 0 20px 40px rgba(0, 0, 0, 0.5)`;
                        e.currentTarget.style.borderColor = cardRarityGlow.glowColor.replace('rgba(', '').replace(')', '').replace(/[\d.]+\)$/, '0.8)');
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isOpened) {
                        e.currentTarget.style.boxShadow = `0 0 0 0 ${cardRarityGlow.glowColor.replace('1)', '0)')}`;
                        e.currentTarget.style.borderColor = '';
                      }
                    }}
                    data-rarity={card.rarity?.toLowerCase() || 'common'}
                  >
                    {card.imageUrlGatherer ? (
                      <CardFaceImage
                        embedded
                        src={card.imageUrlGatherer}
                        alt={card.name}
                        priority={imagePriority}
                        sizes="(max-width: 1024px) 22vw, 140px"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#12123a]/60 flex items-center justify-center">
                        <span className="text-gray-600 text-xs">{t('noImage')}</span>
                      </div>
                    )}
                    {isFeatured && (
                      <div className={`absolute -top-3 left-1/2 -translate-x-1/2 rounded-full ${cardRarityGlow.bg} ${cardRarityGlow.border} px-3 py-1 text-xs font-bold ${cardRarityGlow.text}`}>
                        {t('bestPull')}
                      </div>
                    )}
                    <div className="absolute top-1.5 left-1.5 bg-black/70 backdrop-blur-sm rounded-lg px-1.5 py-0.5 flex items-center gap-1">
                      <Coins className="h-3 w-3 text-amber-400" />
                      <span className="text-[10px] font-bold text-amber-400">{card.coinValue.toFixed(2)}</span>
                    </div>
                    <div className={`absolute bottom-1.5 left-1.5 rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase backdrop-blur-sm ${cardRarityGlow.bg} ${cardRarityGlow.text}`}>
                      {card.rarity || 'Common'}
                    </div>
                  </div>
                  <div className="mt-2 px-0.5 flex flex-col items-center gap-1.5 flex-1 pb-0.5">
                    <p className={`text-xs font-semibold truncate w-full text-center leading-tight ${cardRarityGlow.text}`}>
                      {card.name}
                    </p>
                    <div
                      className="inline-flex items-center justify-center min-w-[4.5rem] rounded-full border border-[#23e6ff]/25 bg-[#0a0a2e]/90 px-2.5 py-1 shadow-[0_0_12px_rgba(35,230,255,0.12)]"
                      title={`${card.pullRate.toFixed(3)}%`}
                    >
                      <span className="text-[11px] font-bold tabular-nums tracking-wide text-[#dffcff]">
                        {card.pullRate.toFixed(3)}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            };

            return (
              <>
                {/* Desktop: 3-column side-by-side layout */}
                <div className="hidden lg:flex items-start gap-5">
                  {/* Left card grid */}
                  <div className="flex-1 grid grid-cols-2 xl:grid-cols-3 gap-3">
                    {leftCards.map((card, i) => renderCard(card, i))}
                  </div>

                  {/* Center: Static control panel */}
                  <div className="w-[400px] flex-shrink-0 rounded-2xl p-6 bg-[#0a0a2e]/[0.94] backdrop-blur-2xl border border-[rgba(255,46,166,0.2)] shadow-[0_8px_60px_rgba(0,0,0,0.8),0_0_50px_rgba(255,46,166,0.12)]">
                    <p className="text-sm font-semibold text-[#8888aa] text-center mb-4">{t('quantity')}</p>
                    <div className="flex justify-center gap-3 mb-5">
                      {[1, 2, 3, 4].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => setQuantity(qty)}
                          className={`touch-target flex h-12 min-h-[48px] w-12 min-w-[48px] items-center justify-center rounded-full text-lg font-bold transition-all duration-200 active:scale-95 ${
                            quantity === qty
                              ? 'bg-[#ff2ea6] text-white shadow-[0_0_20px_rgba(255,46,166,0.4)] scale-110 ring-2 ring-[#ff2ea6]/50 ring-offset-2 ring-offset-[#0a0a2e]'
                              : 'bg-[#1e1e55] text-[#8888aa] border border-[rgba(255,255,255,0.1)] hover:border-[rgba(255,46,166,0.3)] hover:text-[#f0f0f5]'
                          }`}
                        >
                          {qty}
                        </button>
                      ))}
                    </div>
                    <div className="h-px bg-gradient-to-r from-transparent via-[rgba(255,255,255,0.08)] to-transparent mb-4" />
                    <div className="text-center mb-2">
                      <p className="text-[#f0f0f5] text-lg font-semibold">
                        {quantity} &times; {box.price.toFixed(2)} = <span className="text-[#ff2ea6]">{totalCost.toFixed(2)}</span> <span className="text-sm text-[#8888aa]">coins</span>
                      </p>
                    </div>
                    {userCoins !== null && (
                      <p className="text-center text-sm mb-5">
                        <span className="text-[#8888aa]">{t('yourBalance')}: </span>
                        <span className={userCoins >= totalCost ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>{userCoins.toFixed(2)} coins</span>
                        {userCoins >= totalCost && <span className="ml-1.5 text-emerald-400">&#10003;</span>}
                      </p>
                    )}
                    <button
                      onClick={requestOpenConfirm}
                      disabled={sessionStatus === 'loading' || opening || isAutoOpening || (userCoins !== null && userCoins < totalCost)}
                      className="touch-target flex w-full min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#ff2ea6] to-[#8b5cf6] py-4 text-base font-bold text-white transition-all hover:scale-[1.02] hover:from-[#E879F9] hover:to-[#ff2ea6] disabled:opacity-50 disabled:hover:scale-100 active:scale-[0.98] shimmer shadow-[0_0_30px_rgba(255,46,166,0.35)]"
                    >
                      {opening ? (
                        <><div className="w-5 h-5 border-2 border-black/30 border-t-black rounded-full animate-spin" />{t('opening')}</>
                      ) : (
                        <>{quantity > 1 ? t('openPacksPlural', { quantity }) : t('openPacks', { quantity })}</>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDemoOpen}
                      disabled={opening || isAutoOpening || box.cards.length === 0}
                      className="mt-3 flex w-full min-h-[44px] items-center justify-center rounded-xl border border-[rgba(255,255,255,0.12)] bg-[#1e1e55] py-3 text-sm font-semibold text-[#f0f0f5] transition-all hover:border-[#ff2ea6]/40 disabled:opacity-50"
                    >
                      {t('demoOpen')}
                    </button>
                    <p className="mt-2 text-center text-xs text-[#8888aa]">{t('demoOpenHint')}</p>
                    <div className="flex items-center gap-3 my-4">
                      <div className="flex-1 h-px bg-[rgba(255,255,255,0.06)]" />
                      <span className="text-xs text-gray-600 uppercase tracking-wider">or</span>
                      <div className="flex-1 h-px bg-[rgba(255,255,255,0.06)]" />
                    </div>
                    <div>
                      <div className="flex items-center justify-center gap-2 mb-3">
                        <Zap className="w-4 h-4 text-amber-400" />
                        <span className="text-sm font-semibold text-[#8888aa]">{t('autoOpen')}</span>
                        <InfoTooltip infoKey="pack.open.autoOpen" />
                      </div>
                      {isAutoOpening ? (
                        <div className="space-y-3">
                          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 grid grid-cols-3 gap-3 text-center">
                            <div><p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">{t('boxesOpened')}</p><p className="text-base font-bold text-[#f0f0f5]">{autoBoxesOpened}</p></div>
                            <div><p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">{t('spent')}</p><p className="text-base font-bold text-amber-400">{autoCoinsSpent.toFixed(2)}</p></div>
                            <div><p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">{t('remaining')}</p><p className="text-base font-bold text-[#E879F9]">{(userCoins ?? 0).toFixed(2)}</p></div>
                          </div>
                          <button onClick={handleAutoStop} className="w-full py-2.5 rounded-xl border-2 border-red-500/70 bg-red-500/10 hover:bg-red-500/20 text-red-400 font-semibold transition-all flex items-center justify-center gap-2">
                            <Square className="w-4 h-4 fill-current" />{t('stop')}
                          </button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <Coins className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                            <input type="number" min="0" step="any" value={autoMaxCoins} onChange={(e) => setAutoMaxCoins(e.target.value)} placeholder={t('maxCoinsPlaceholder')} className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-[#1e1e55] border border-[rgba(255,255,255,0.06)] text-[#f0f0f5] placeholder-gray-600 text-sm focus:border-amber-500/60 focus:outline-none" />
                          </div>
                          <button
                            onClick={requestAutoConfirm}
                            disabled={sessionStatus === 'loading' || opening || (userCoins !== null && userCoins < box.price)}
                            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white font-semibold text-sm transition-all hover:scale-[1.02] disabled:opacity-50 disabled:hover:scale-100 flex items-center gap-2 flex-shrink-0"
                          >
                            <Zap className="w-4 h-4" />{t('start')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right card grid */}
                  <div className="flex-1 grid grid-cols-2 xl:grid-cols-3 gap-3">
                    {rightCards.map((card, i) => renderCard(card, midpoint + i))}
                  </div>
                </div>

                {/* Mobile/Tablet: Panel on top, cards below */}
                <div className="lg:hidden space-y-6">
                  {/* Control panel */}
                  <div className="rounded-2xl p-6 bg-[#0a0a2e]/[0.94] backdrop-blur-2xl border border-[rgba(255,46,166,0.2)] shadow-[0_8px_60px_rgba(0,0,0,0.8),0_0_50px_rgba(255,46,166,0.12)]">
                    <p className="text-sm font-semibold text-[#8888aa] text-center mb-4">{t('quantity')}</p>
                    <div className="flex justify-center gap-3 mb-5">
                      {[1, 2, 3, 4].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => setQuantity(qty)}
                          className={`touch-target flex h-12 min-h-[48px] w-12 min-w-[48px] items-center justify-center rounded-full text-lg font-bold transition-all duration-200 active:scale-95 ${
                            quantity === qty
                              ? 'bg-[#ff2ea6] text-white shadow-[0_0_20px_rgba(255,46,166,0.4)] scale-110 ring-2 ring-[#ff2ea6]/50 ring-offset-2 ring-offset-[#0a0a2e]'
                              : 'bg-[#1e1e55] text-[#8888aa] border border-[rgba(255,255,255,0.1)] hover:border-[rgba(255,46,166,0.3)] hover:text-[#f0f0f5]'
                          }`}
                        >
                          {qty}
                        </button>
                      ))}
                    </div>
                    <div className="h-px bg-gradient-to-r from-transparent via-[rgba(255,255,255,0.08)] to-transparent mb-4" />
                    <div className="text-center mb-2">
                      <p className="text-[#f0f0f5] text-lg font-semibold">
                        {quantity} &times; {box.price.toFixed(2)} = <span className="text-[#ff2ea6]">{totalCost.toFixed(2)}</span> <span className="text-sm text-[#8888aa]">coins</span>
                      </p>
                    </div>
                    {userCoins !== null && (
                      <p className="text-center text-sm mb-5">
                        <span className="text-[#8888aa]">{t('yourBalance')}: </span>
                        <span className={userCoins >= totalCost ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>{userCoins.toFixed(2)} coins</span>
                        {userCoins >= totalCost && <span className="ml-1.5 text-emerald-400">&#10003;</span>}
                      </p>
                    )}
                    <button
                      onClick={requestOpenConfirm}
                      disabled={sessionStatus === 'loading' || opening || isAutoOpening || (userCoins !== null && userCoins < totalCost)}
                      className="touch-target flex w-full min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#ff2ea6] to-[#8b5cf6] py-4 text-base font-bold text-white transition-all hover:scale-[1.02] hover:from-[#E879F9] hover:to-[#ff2ea6] disabled:opacity-50 disabled:hover:scale-100 active:scale-[0.98] shimmer shadow-[0_0_30px_rgba(255,46,166,0.35)]"
                    >
                      {opening ? (
                        <><div className="w-5 h-5 border-2 border-black/30 border-t-black rounded-full animate-spin" />{t('opening')}</>
                      ) : (
                        <>{quantity > 1 ? t('openPacksPlural', { quantity }) : t('openPacks', { quantity })}</>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDemoOpen}
                      disabled={opening || isAutoOpening || box.cards.length === 0}
                      className="mt-3 flex w-full min-h-[44px] items-center justify-center rounded-xl border border-[rgba(255,255,255,0.12)] bg-[#1e1e55] py-3 text-sm font-semibold text-[#f0f0f5] transition-all hover:border-[#ff2ea6]/40 disabled:opacity-50"
                    >
                      {t('demoOpen')}
                    </button>
                    <p className="mt-2 text-center text-xs text-[#8888aa]">{t('demoOpenHint')}</p>
                    <div className="flex items-center gap-3 my-4">
                      <div className="flex-1 h-px bg-[rgba(255,255,255,0.06)]" />
                      <span className="text-xs text-gray-600 uppercase tracking-wider">or</span>
                      <div className="flex-1 h-px bg-[rgba(255,255,255,0.06)]" />
                    </div>
                    <div>
                      <div className="flex items-center justify-center gap-2 mb-3">
                        <Zap className="w-4 h-4 text-amber-400" />
                        <span className="text-sm font-semibold text-[#8888aa]">{t('autoOpen')}</span>
                        <InfoTooltip infoKey="pack.open.autoOpen" />
                      </div>
                      {isAutoOpening ? (
                        <div className="space-y-3">
                          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 grid grid-cols-3 gap-3 text-center">
                            <div><p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">{t('boxesOpened')}</p><p className="text-base font-bold text-[#f0f0f5]">{autoBoxesOpened}</p></div>
                            <div><p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">{t('spent')}</p><p className="text-base font-bold text-amber-400">{autoCoinsSpent.toFixed(2)}</p></div>
                            <div><p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">{t('remaining')}</p><p className="text-base font-bold text-[#E879F9]">{(userCoins ?? 0).toFixed(2)}</p></div>
                          </div>
                          <button onClick={handleAutoStop} className="w-full py-2.5 rounded-xl border-2 border-red-500/70 bg-red-500/10 hover:bg-red-500/20 text-red-400 font-semibold transition-all flex items-center justify-center gap-2">
                            <Square className="w-4 h-4 fill-current" />{t('stop')}
                          </button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <Coins className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                            <input type="number" min="0" step="any" value={autoMaxCoins} onChange={(e) => setAutoMaxCoins(e.target.value)} placeholder={t('maxCoinsPlaceholder')} className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-[#1e1e55] border border-[rgba(255,255,255,0.06)] text-[#f0f0f5] placeholder-gray-600 text-sm focus:border-amber-500/60 focus:outline-none" />
                          </div>
                          <button
                            onClick={requestAutoConfirm}
                            disabled={sessionStatus === 'loading' || opening || (userCoins !== null && userCoins < box.price)}
                            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white font-semibold text-sm transition-all hover:scale-[1.02] disabled:opacity-50 disabled:hover:scale-100 flex items-center gap-2 flex-shrink-0"
                          >
                            <Zap className="w-4 h-4" />{t('start')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Cards grid below panel on mobile */}
                  {visibleCards.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {visibleCards.map((card, i) => renderCard(card, i))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-[#8888aa]"><p>{box.cards.length === 0 ? t('noCardsAvailable') : t('noCardsMatch')}</p></div>
                  )}
                </div>
              </>
            );
          })()}

          {/* Your Pulls */}
          {pulls.length > 0 && (
            <div className="bg-[#1e1e55]/60 backdrop-blur-sm border border-[rgba(255,255,255,0.1)] shadow-lg rounded-2xl p-6 mt-6">
              <h2 className="text-xl font-bold text-[#f0f0f5] mb-4">{t('yourPulls')}</h2>
              <div className={`grid gap-5 ${
                pulls.length === 1 ? 'grid-cols-1 max-w-xs mx-auto' :
                pulls.length === 2 ? 'grid-cols-2 max-w-md mx-auto' :
                pulls.length === 3 ? 'grid-cols-3 max-w-2xl mx-auto' :
                pulls.length <= 6 ? 'grid-cols-2 sm:grid-cols-3' :
                'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
              }`}>
                {pulls.map((pull) => {
                  const isFeatured = pull.id === featuredPullId;
                  const pullRarityGlow = getRarityGlow(pull.card?.rarity);
                  return (
                    <div
                      key={pull.id}
                      className="relative group rounded-2xl p-3 flex flex-col h-full transition-all duration-300"
                      style={{
                        background: 'linear-gradient(145deg, rgba(30, 41, 59, 0.5) 0%, rgba(15, 23, 42, 0.6) 100%)',
                        border: '1px solid rgba(255, 255, 255, 0.06)',
                      }}
                    >
                      {/* Glow effect behind pulled card on hover */}
                      <div 
                        className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 blur-2xl -z-10"
                        style={{
                          background: `radial-gradient(circle at center, ${pullRarityGlow.glowColor}, transparent 70%)`,
                          transform: 'scale(1.15)',
                        }}
                      />
                      
                      <div
                        className={`relative aspect-[63/88] w-full rounded-xl overflow-hidden border transition-all duration-300 ${
                          isFeatured 
                            ? `${pullRarityGlow.border} ring-2 ring-amber-400/40 scale-[1.02]` 
                            : `${pullRarityGlow.border.replace('border-', 'border-').replace('400', '400/60')} group-hover:-translate-y-1 group-hover:scale-[1.03]`
                        }`}
                        onMouseEnter={(e) => {
                          if (!isFeatured) {
                            e.currentTarget.style.boxShadow = `
                              0 0 30px 8px ${pullRarityGlow.glowColor.replace('1)', '0.7)')},
                              0 0 60px 15px ${pullRarityGlow.glowColor.replace('1)', '0.4)')},
                              0 25px 50px rgba(0, 0, 0, 0.6)
                            `;
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isFeatured) {
                            e.currentTarget.style.boxShadow = '';
                          }
                        }}
                      >
                      {pull.card?.imageUrlGatherer && (
                        <Image src={pull.card.imageUrlGatherer} alt={pull.card.name} fill className="object-cover" unoptimized />
                      )}
                      {isFeatured && (
                        <div className={`absolute top-2 right-2 rounded-full backdrop-blur-sm ${pullRarityGlow.bg} ${pullRarityGlow.border} px-2 py-0.5 text-[10px] font-bold ${pullRarityGlow.text}`}>
                          {t('bestPull')}
                        </div>
                      )}
                      {/* Rarity indicator */}
                      <div className={`absolute top-2 left-2 rounded-full backdrop-blur-sm px-2 py-0.5 text-[9px] font-bold uppercase ${pullRarityGlow.bg} ${pullRarityGlow.text}`}>
                        {pull.card?.rarity || 'Common'}
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 bg-black/70 backdrop-blur-sm p-2">
                        <p className="text-xs text-white truncate">{pull.card?.name}</p>
                        <p className={`text-xs ${pullRarityGlow.text}`}>{pull.card?.coinValue?.toFixed(2)} coins</p>
                      </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  onClick={() => router.push('/collection')}
                  className="px-6 py-3 rounded-xl font-semibold text-[#f0f0f5] gradient-border bg-[#06061a]/50 hover:bg-[#12123a]/50 transition-all"
                >
                  {t('viewCollection')}
                </button>
                <button
                  onClick={() => {
                    clearRevealTimeouts();
                    setPulls([]);
                    setOpenedCardIds(new Set());
                    setFeaturedPullId(null);
                    setFeaturedCardId(null);
                  }}
                  className="px-6 py-3 bg-[#ff2ea6] text-white font-semibold rounded-xl transition-all hover:scale-105 shadow-[0_0_24px_rgba(255,46,166,0.3)]"
                >
                  {t('openMore')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Card Zoom Modal */}
      {zoomedCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setZoomedCard(null); }}
        >
          <div className="absolute inset-0 bg-black/90 backdrop-blur-xl" />
          <div className="relative max-w-lg w-full flex flex-col items-center animate-in fade-in zoom-in-95 duration-200">
            <button
              onClick={() => setZoomedCard(null)}
              className="absolute top-2 right-2 sm:-top-14 sm:right-0 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all hover:scale-110"
            >
              <X className="h-6 w-6" />
            </button>

            <div
              className="relative w-full max-w-xs aspect-[63/88] mb-6 rounded-2xl overflow-hidden shadow-2xl shadow-black/50"
              style={{
                boxShadow: `0 0 20px ${getRarityGlow(zoomedCard.rarity).glowColor}, 0 0 40px ${getRarityGlow(zoomedCard.rarity).glowColor.replace('1)', '0.25)')}, 0 0 60px ${getRarityGlow(zoomedCard.rarity).glowColor.replace('1)', '0.1)')}`,
                border: `3px solid ${getRarityGlow(zoomedCard.rarity).glowColor}`,
              }}
            >
              {zoomedCard.imageUrlGatherer ? (
                <Image
                  src={zoomedCard.imageUrlGatherer}
                  alt={zoomedCard.name}
                  fill
                  className="object-cover"
                  sizes="(max-width: 768px) 90vw, 420px"
                  unoptimized
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-[#12123a] text-5xl">🃏</div>
              )}
            </div>

            <div className="bg-[#1e1e55] border border-[rgba(255,255,255,0.15)] shadow-lg rounded-2xl p-6 w-full text-center">
              {(() => {
                const glow = getRarityGlow(zoomedCard.rarity);
                return (
                  <div
                    className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold mb-4"
                    style={{
                      color: glow.glowColor,
                      backgroundColor: glow.glowColor.replace('1)', '0.12)').replace('0.6)', '0.12)').replace('0.8)', '0.12)').replace('0.9)', '0.12)'),
                      border: `1px solid ${glow.glowColor.replace('1)', '0.3)').replace('0.6)', '0.3)').replace('0.8)', '0.3)').replace('0.9)', '0.3)')}`,
                    }}
                  >
                    {zoomedCard.rarity || 'Common'}
                  </div>
                );
              })()}

              <h2 className="text-2xl font-bold text-white mb-2">{zoomedCard.name}</h2>
              {box && <p className="text-[#8888aa] mb-4">{box.name}</p>}

              <div className="flex items-center justify-center gap-6 mb-2">
                <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
                  <Coins className="h-5 w-5 text-amber-400" />
                  <span className="text-xl font-bold text-amber-400">{zoomedCard.coinValue.toFixed(2)}</span>
                  <span className="text-amber-400/70 text-sm">coins</span>
                </div>
                <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10">
                  <span className="text-sm font-semibold text-[#f0f0f5]">{zoomedCard.pullRate.toFixed(3)}%</span>
                  <span className="text-[#8888aa] text-sm">{t('pullRate')}</span>
                </div>
              </div>
              <p className="text-sm text-[#8888aa]">{t('conditionNearMint')}</p>
            </div>
          </div>
        </div>
      )}

      {/* Pack Opening Flow — handles booster, card reveal, best pull */}
      {deckPhase === 'opening' && activeOpeningPulls && activeOpeningPulls.length > 0 && (
        <PackOpeningFlow
          key={activeOpeningPulls.map((p) => p.id).join('-')}
          pulls={activeOpeningPulls}
          boxName={box.name}
          cardsPerPack={box.cardsPerPack}
          heroImageUrl={sealedChaseImageUrl}
          chaseRarity={chaseCard?.rarity ?? null}
          cardBackUrl={cardBackSrc}
          bestPullId={featuredPullId}
          onComplete={finishPackOpening}
          onSkip={finishPackOpening}
        />
      )}

      {/* Summary Overlay */}
      {deckPhase === 'summary' && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/95 backdrop-blur-sm">
          <div className="flex min-h-full justify-center p-4 pb-16">
          <div className="relative m-auto flex w-full max-w-2xl flex-col items-center py-8">

            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">{t('openingResults')}</p>
            <h2 className="text-2xl font-bold text-[#f0f0f5] mb-6">
              {(() => {
                const boxes = Math.round(pulls.length / (box.cardsPerPack || 1));
                const unique = new Set(pulls.map(p => p.card?.id ?? p.id)).size;
                return `${boxes} Pack${boxes !== 1 ? 's' : ''} · ${pulls.length} Card${pulls.length !== 1 ? 's' : ''}${unique < pulls.length ? ` (${unique} unique)` : ''}`;
              })()}
            </h2>

            {/* Card grid — grouped by card, sorted best first */}
            {(() => {
              // Group duplicate cards together
              const groupMap: Record<string, { cardId: string; card: any; pullIds: string[]; isFeatured: boolean }> = {};
              for (const pull of pulls) {
                const cardId = pull.card?.id ?? pull.id;
                if (!groupMap[cardId]) {
                  groupMap[cardId] = { cardId, card: pull.card, pullIds: [], isFeatured: false };
                }
                groupMap[cardId].pullIds.push(pull.id);
                if (pull.id === featuredPullId) groupMap[cardId].isFeatured = true;
              }
              // Sort by coin value descending (best first)
              const groups = Object.values(groupMap).sort(
                (a, b) => (b.card?.coinValue ?? 0) - (a.card?.coinValue ?? 0)
              );
              return (
                <div className="mb-8 flex w-full flex-wrap items-start justify-center gap-3">
                  {groups.map((group) => {
                    const rarityGlow = getRarityGlow(group.card?.rarity);
                    const fx = getRarityEffects(rarityGlow.lindwurm);
                    const isFeatured = group.isFeatured;
                    const shimmerBg = `linear-gradient(105deg, transparent, ${rarityGlow.glowColor.replace('1)', '0.35)')}, transparent)`;
                    return (
                      <div key={group.cardId} className="relative flex w-[min(240px,calc(100vw-2rem))] shrink-0 flex-col">
                        {/* Count badge */}
                        {group.pullIds.length > 1 && (
                          <div className="absolute top-1.5 left-1.5 z-30 bg-[#06061a]/90 border border-[rgba(255,255,255,0.06)] text-[#f0f0f5] text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none pointer-events-none">
                            ×{group.pullIds.length}
                          </div>
                        )}
                        {/* Outer wrapper: no overflow-hidden so sparks + glow bleed out */}
                        <div className="relative w-full" style={{ aspectRatio: '5 / 7' }}>
                          {/* Pulsing glow halo */}
                          {fx.glowClass && (
                            <div className={`absolute inset-0 rounded-xl pointer-events-none ${fx.glowClass}`} />
                          )}
                          {/* Card image */}
                          <div
                            className={`absolute inset-0 rounded-xl overflow-hidden border ${
                              isFeatured ? `${rarityGlow.border} ring-2 ring-amber-400/40` : rarityGlow.border
                            }`}
                            style={{
                              boxShadow: isFeatured
                                ? `0 0 24px 6px ${rarityGlow.glowColor.replace('1)', '0.5)')}`
                                : `0 0 12px 2px ${rarityGlow.glowColor.replace('1)', '0.25)')}`,
                            }}
                          >
                            {group.card?.imageUrlGatherer ? (
                              <Image src={group.card.imageUrlGatherer} alt={group.card.name} fill className="object-contain bg-black" unoptimized />
                            ) : (
                              <div className="w-full h-full bg-[#12123a] flex items-center justify-center">
                                <span className="text-gray-600 text-xs">{t('noImage')}</span>
                              </div>
                            )}
                            {/* Shimmer sweep (rare+) */}
                            {fx.shimmerDur && (
                              <div className="absolute inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 10 }}>
                                <div className="rarity-shimmer-line" style={{ background: shimmerBg, animationDuration: fx.shimmerDur }} />
                              </div>
                            )}
                            {/* Name + value */}
                            <div className="absolute bottom-0 left-0 right-0 px-1.5 py-1 bg-black/70 backdrop-blur-sm" style={{ zIndex: 20 }}>
                              <p className="text-[10px] text-white truncate">{group.card?.name}</p>
                              <p className={`text-[10px] font-semibold ${rarityGlow.text}`}>
                                {group.card?.coinValue?.toFixed(2)} coins
                                {group.pullIds.length > 1 && <span className="text-[#8888aa] font-normal"> ×{group.pullIds.length}</span>}
                              </p>
                            </div>
                          </div>
                          {/* Spark particles */}
                          {fx.sparks?.map((s, i) => (
                            <span key={i} className="spark-particle" style={{
                              left: `${s.x}%`, top: `${s.y}%`,
                              width: `${s.size}px`, height: `${s.size}px`,
                              background: rarityGlow.particleColor,
                              boxShadow: `0 0 ${s.size * 2}px ${s.size}px ${rarityGlow.glowColor.replace('1)', '0.7)')}`,
                              animationDelay: `${s.delay}s`, animationDuration: `${s.dur}s`,
                              zIndex: 30,
                            }} />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            <p className="text-sm text-[#8888aa] text-center mb-5 max-w-md">
              {t('sellInCollectionHint')}
            </p>

            {/* Total value */}
            <div className="flex items-center gap-3 px-8 py-4 rounded-2xl bg-white/[0.04] border border-white/[0.08] mb-6">
              <Coins className="w-6 h-6 text-amber-400 flex-shrink-0" />
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-widest">{t('totalValue')}</p>
                <p className="text-2xl font-bold text-[#f0f0f5]">
                  {pulls.reduce((sum, p) => sum + (p.card?.coinValue ?? 0), 0).toFixed(2)} coins
                </p>
              </div>
            </div>

            {isDemoOpen && (
              <p className="mb-4 text-sm text-[#8888aa] text-center">{t('demoResultHint')}</p>
            )}
            <div className="flex flex-col sm:flex-row gap-3 w-full max-w-md">
              {!isDemoOpen && (
                <Link
                  href="/collection"
                  className="flex-1 px-6 py-3 text-center rounded-xl font-semibold text-[#f0f0f5] gradient-border bg-[#06061a]/50 hover:bg-[#12123a]/50 transition-all"
                >
                  {t('viewCollection')}
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setDeckPhase('idle');
                  setPulls([]);
                  setOpenedCardIds(new Set());
                  setFeaturedPullId(null);
                  setFeaturedCardId(null);
                  setIsDemoOpen(false);
                }}
                className="flex-1 px-8 py-3 bg-[#ff2ea6] hover:bg-[#E879F9] text-white font-semibold rounded-xl transition-all hover:scale-105 shadow-[0_0_24px_rgba(255,46,166,0.3)]"
              >
                {isDemoOpen ? t('demoOpen') : t('openPack')}
              </button>
            </div>
          </div>
          </div>
          {!isDemoOpen && <FairSeedPanel proofs={fairProofs} />}
        </div>
      )}

      {/* Auto-open confirmation dialog */}
      {showAutoConfirm && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[10040] flex items-end justify-center p-4 sm:items-center">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowAutoConfirm(false)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-[#12123a] border border-[rgba(255,255,255,0.06)] p-6 shadow-2xl">
            <div className="flex items-center gap-2 mb-1">
              <Zap className="w-5 h-5 text-amber-400" />
              <h3 className="text-lg font-bold text-[#f0f0f5]">{t('startAutoOpen')}</h3>
            </div>
            <p className="text-[#8888aa] text-sm mb-3">
              {autoMaxCoins !== '' && !isNaN(parseFloat(autoMaxCoins))
                ? <>{t('autoOpenDesc')} <span className="text-amber-400 font-semibold">{parseFloat(autoMaxCoins).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} coins</span></>
                : <>{t('autoOpenDesc')} <span className="text-amber-400 font-semibold">{(userCoins ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} coins</span></>
              }
            </p>
            <label className={`mb-5 flex min-h-[48px] cursor-pointer items-start gap-3 text-left text-xs leading-relaxed text-[#8888aa] ${consentNeeded && !digitalWithdrawalConsent ? 'rounded-xl p-2 ring-2 ring-[#ff2ea6]' : ''}`}>
              <input
                type="checkbox"
                checked={digitalWithdrawalConsent}
                onChange={(e) => {
                  setDigitalWithdrawalConsent(e.target.checked);
                  if (e.target.checked) setConsentNeeded(false);
                }}
                className="mt-0.5 shrink-0 accent-[#ff2ea6]"
                style={{ width: 28, height: 28 }}
              />
              <span>{t('digitalWithdrawalConsent')}</span>
            </label>
            <div className="flex gap-3">
              <button
                onClick={() => setShowAutoConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-[rgba(255,255,255,0.06)] text-[#8888aa] hover:text-[#f0f0f5] hover:border-[rgba(255,255,255,0.12)] font-medium transition-colors"
              >
                {t('stop')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!digitalWithdrawalConsent) {
                    setConsentNeeded(true);
                    return;
                  }
                  setShowAutoConfirm(false);
                  handleAutoOpen();
                }}
                className={`flex-1 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-white font-semibold transition-all hover:scale-[1.02] flex items-center justify-center gap-2 ${digitalWithdrawalConsent ? '' : 'opacity-70'}`}
              >
                <Zap className="w-4 h-4" />
                {t('start')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Confirmation dialog */}
      {showConfirm && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[10040] flex items-end justify-center p-4 sm:items-center">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setShowConfirm(false)}
          />
          {/* Dialog */}
          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-[#12123a] border border-[rgba(255,255,255,0.06)] p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-[#f0f0f5] mb-1">{t('confirmOpen', { count: quantity })}</h3>
            <p className="text-[#8888aa] text-sm mb-3">
              {t('confirmCost', { cost: totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}
              {' '}{t('cannotBeUndone')}
            </p>
            <label className={`mb-5 flex min-h-[48px] cursor-pointer items-start gap-3 text-left text-xs leading-relaxed text-[#8888aa] ${consentNeeded && !digitalWithdrawalConsent ? 'rounded-xl p-2 ring-2 ring-[#ff2ea6]' : ''}`}>
              <input
                type="checkbox"
                checked={digitalWithdrawalConsent}
                onChange={(e) => {
                  setDigitalWithdrawalConsent(e.target.checked);
                  if (e.target.checked) setConsentNeeded(false);
                }}
                className="mt-0.5 shrink-0 accent-[#ff2ea6]"
                style={{ width: 28, height: 28 }}
              />
              <span>{t('digitalWithdrawalConsent')}</span>
            </label>
            <div className="flex gap-3">
              <button
                onClick={() => setShowConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-[rgba(255,255,255,0.06)] text-[#8888aa] hover:text-[#f0f0f5] hover:border-[rgba(255,255,255,0.12)] font-medium transition-colors"
              >
                {t('stop')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!digitalWithdrawalConsent) {
                    setConsentNeeded(true);
                    return;
                  }
                  setShowConfirm(false);
                  handleOpen();
                }}
                className={`flex-1 py-2.5 rounded-xl bg-[#ff2ea6] hover:bg-[#E879F9] text-white font-semibold transition-all hover:scale-[1.02] flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(255,46,166,0.3)] ${digitalWithdrawalConsent ? '' : 'opacity-70'}`}
              >
                <Coins className="w-4 h-4" />
                {t('openPack')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {deckPhase === 'idle' && !showConfirm && !showAutoConfirm && (
        <div className="fixed inset-x-0 bottom-0 z-[60] border-t border-white/10 bg-[#06061a]/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
          <button
            type="button"
            onClick={requestOpenConfirm}
            disabled={sessionStatus === 'loading' || opening || isAutoOpening || (userCoins !== null && userCoins < totalCost)}
            className="touch-target flex w-full min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#ff2ea6] to-[#8b5cf6] py-3 pr-14 text-base font-bold text-white disabled:opacity-50"
          >
            {quantity > 1 ? t('openPacksPlural', { quantity }) : t('openPacks', { quantity })}
          </button>
          <button
            type="button"
            onClick={handleDemoOpen}
            disabled={opening || isAutoOpening || box.cards.length === 0}
            className="mt-2 flex w-full min-h-[44px] items-center justify-center rounded-xl border border-[rgba(255,255,255,0.12)] bg-[#1e1e55] py-2.5 text-sm font-semibold text-[#f0f0f5] disabled:opacity-50"
          >
            {t('demoOpen')}
          </button>
        </div>
      )}
    </div>
  );
}
