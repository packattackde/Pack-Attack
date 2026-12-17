import Link from 'next/link';
import { DEFAULT_CARD_BACK_SRC } from '@/lib/card-back';
import type { LandingBox, LandingCard, LandingPull, LandingStats } from '@/components/LandingPage';

function rarityTone(rarity: string): string {
  const r = rarity.toLowerCase();
  if (r.includes('mythic') || r.includes('legendary') || r.includes('secret') || r.includes('ultra')) return 'text-[#ff9e2c]';
  if (r.includes('rare') || r.includes('foil') || r.includes('holo') || r.includes('epic')) return 'text-[#e8b34b]';
  return 'text-[#23e6ff]';
}

function Torii({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 72" className={className} aria-hidden="true">
      <path
        d="M4 16h56M8 16v7h48v-7M16 23v36M48 23v36M12 34h40M20 16c4-8 20-8 24 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Gem({ className }: { className?: string }) {
  return <i className={`pointer-events-none absolute z-10 h-3 w-3 rotate-45 ${className}`} />;
}

function ForgeFrame({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <Gem className="-top-1.5 left-1/2 -translate-x-1/2 bg-[#ff2ea6] shadow-[0_0_12px_#ff2ea6]" />
      <Gem className="-bottom-1.5 left-1/2 -translate-x-1/2 bg-[#23e6ff] shadow-[0_0_12px_#23e6ff]" />
      <div
        className="relative overflow-hidden border border-[#23e6ff]/40 bg-[#070512]/88"
        style={{ boxShadow: 'inset 0 0 0 1px rgba(255,46,166,0.32), 0 0 28px rgba(139,92,246,0.16)' }}
      >
        <span className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 border-l border-t border-[#23e6ff]/80" />
        <span className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 border-r border-t border-[#ff2ea6]/80" />
        <span className="pointer-events-none absolute bottom-2.5 left-2.5 h-3.5 w-3.5 border-b border-l border-[#ff2ea6]/80" />
        <span className="pointer-events-none absolute bottom-2.5 right-2.5 h-3.5 w-3.5 border-b border-r border-[#23e6ff]/80" />
        {children}
      </div>
    </div>
  );
}

function ForgeWord({
  text,
  rim,
  fill,
  glow,
}: {
  text: string;
  rim: string;
  fill: string;
  glow: string;
}) {
  return (
    <div
      className="relative font-orbitron font-black leading-[0.86] tracking-[0.04em]"
      style={{ fontSize: 'clamp(3.1rem, 11vw, 7.2rem)', filter: glow }}
    >
      <span className="absolute inset-0 text-center text-[#080418]" style={{ WebkitTextStroke: '12px #080418' }} aria-hidden="true">{text}</span>
      <span className="absolute inset-0 text-center" style={{ WebkitTextStroke: `6px ${rim}`, color: rim }} aria-hidden="true">{text}</span>
      <span className="absolute inset-0 text-center text-[#080418]" style={{ WebkitTextStroke: '2px #080418' }} aria-hidden="true">{text}</span>
      <span className={`relative block bg-clip-text text-transparent ${fill}`}>{text}</span>
    </div>
  );
}

function LiveTicker({ pulls }: { pulls: LandingPull[] }) {
  const row = pulls.length === 0
    ? <span className="px-8 text-sm tracking-wide text-[#9a94b8]">No pulls yet — be the first to rip a pack.</span>
    : [...pulls, ...pulls].map((p, i) => (
        <span key={`${p.cardName}-${i}`} className="px-8 text-sm tracking-wide text-[#9a94b8]">
          <b className="text-[#eeecf7]">{p.userName}</b>
          {' pulled '}
          <b className={rarityTone(p.rarity)}>{p.cardName}{p.rarity ? ` — ${p.rarity}` : ''}</b>
        </span>
      ));
  return (
    <div className="relative z-[2] flex items-center overflow-hidden border-y border-[#ff2ea6]/40 bg-[#070512] py-3">
      <div className="shrink-0 whitespace-nowrap border-r border-[#ff2ea6]/40 px-4 font-orbitron text-[0.68rem] font-bold tracking-[0.2em] text-[#ff2ea6]">
        <span className="animate-pulse">●</span> LIVE PULLS
      </div>
      <div className="flex whitespace-nowrap" style={{ animation: pulls.length > 2 ? 'cardBackTicker 32s linear infinite' : undefined }}>
        {row}
      </div>
    </div>
  );
}

const FEATURES = [
  { title: 'PACK RIPPING', jp: 'パック開封', body: 'Crack boxes and packs with cinematic reveal animations. Every rare flash lights up the district.', mark: '開' },
  { title: 'PULL BATTLES', jp: '開封バトル', body: 'Face other collectors head-to-head. Four battle modes decide who walks away with the loot.', mark: '戦' },
  { title: 'COLLECTION VAULT', jp: 'コレクション', body: "Every pull is tracked, valued, and stored in your vault. Watch your collection's worth grow in real time.", mark: '集' },
  { title: 'COIN ECONOMY', jp: 'コイン経済', body: 'Earn coins from battles and daily streaks. Spend them on new boxes — the forge never sleeps.', mark: '貨' },
];

const MODES = [
  { kanji: '常', title: 'NORMAL', desc: 'Highest total pull value wins the pot. Pure firepower.', tag: 'CLASSIC DUEL', color: '#23e6ff' },
  { kanji: '逆', title: 'UPSIDE-DOWN', desc: 'Lowest total value takes it all. Bad luck becomes your weapon.', tag: 'CHAOS RULES', color: '#ff2ea6' },
  { kanji: '撃', title: 'JACKPOT', desc: 'One card decides everything — the single highest pull wins.', tag: 'ONE SHOT', color: '#ff9e2c' },
  { kanji: '共', title: 'SHARE', desc: 'The pack splits the spoils. Everyone leaves with something.', tag: 'PACK MENTALITY', color: '#8b5cf6' },
];

export function LandingPageCardBack({
  pulls,
  heroCards,
  boxes,
  stats,
}: {
  pulls: LandingPull[];
  heroCards: LandingCard[];
  boxes: LandingBox[];
  stats: LandingStats;
}) {
  const shownCards = heroCards.slice(0, 3);
  const fan = shownCards.length > 0 ? shownCards : [null, null, null];

  return (
    <div className="-mt-[72px] bg-[#05040c] text-[#eeecf7]">
      <style dangerouslySetInnerHTML={{ __html: '@keyframes cardBackTicker { to { transform: translateX(-50%); } }' }} />

      <header
        className="relative overflow-hidden px-4 pb-16 pt-28 sm:px-6 sm:pt-36"
        style={{
          background:
            'radial-gradient(ellipse 50% 42% at 50% 38%, rgba(255,46,166,0.16), transparent 62%), radial-gradient(ellipse 36% 30% at 50% 62%, rgba(35,230,255,0.10), transparent 70%), #05040c',
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage:
              'linear-gradient(rgba(35,230,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,46,166,0.05) 1px, transparent 1px)',
            backgroundSize: '42px 42px',
            maskImage: 'radial-gradient(ellipse 70% 60% at 50% 42%, #000 30%, transparent 78%)',
          }}
        />

        <ForgeFrame className="relative z-10 mx-auto max-w-3xl">
          <Torii className="absolute left-3 top-3 hidden h-10 w-10 text-[#23e6ff]/80 sm:block" />
          <Torii className="absolute right-3 top-3 hidden h-10 w-10 text-[#ff2ea6]/80 sm:block" />
          <Torii className="absolute bottom-3 left-3 hidden h-10 w-10 text-[#ff2ea6]/70 sm:block" />
          <Torii className="absolute bottom-3 right-3 hidden h-10 w-10 text-[#23e6ff]/70 sm:block" />

          <div className="relative px-4 py-10 text-center sm:px-12 sm:py-14">
            <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#ff5cc0] via-[#ff2ea6] to-[#a3176b] font-jp text-3xl font-black text-white shadow-[0_0_28px_rgba(255,46,166,0.85)]">
              引
            </div>

            <ForgeWord
              text="PULL"
              rim="#23e6ff"
              fill="bg-gradient-to-b from-white via-[#f1fbff] to-[#9fe9ff]"
              glow="drop-shadow(0 0 18px rgba(35,230,255,0.55))"
            />
            <ForgeWord
              text="FORGE"
              rim="#ff2ea6"
              fill="bg-gradient-to-b from-[#fff6cf] via-[#ff7a2c] to-[#ff2ea6]"
              glow="drop-shadow(0 0 18px rgba(255,46,166,0.6))"
            />

            <p className="mt-4 font-jp text-sm tracking-[0.45em] text-[#dffcff] drop-shadow-[0_0_12px_rgba(35,230,255,0.85)] sm:text-base">
              プルフォージ
            </p>
            <p className="mt-3 font-orbitron text-[0.68rem] font-bold tracking-[0.42em] text-[#f3eefe] drop-shadow-[0_0_12px_rgba(255,46,166,0.7)] sm:text-xs">
              FORGED IN NEON
            </p>
            <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-[#b7b1cf] sm:text-base">
              Rip packs. Battle for the biggest pull. Every card is forged in neon.
            </p>

            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className="inline-flex items-center justify-center bg-gradient-to-r from-[#ff2ea6] to-[#ff6ec4] px-8 py-3.5 font-orbitron text-sm font-bold uppercase tracking-[0.18em] text-[#14041f] shadow-[0_0_26px_rgba(255,46,166,0.75)] transition-transform hover:-translate-y-0.5"
              >
                Enter the Forge
              </Link>
              <Link
                href="/boxes"
                className="inline-flex items-center justify-center border border-[#23e6ff] bg-[rgba(35,230,255,0.04)] px-8 py-3.5 font-orbitron text-sm font-bold uppercase tracking-[0.18em] text-[#23e6ff] shadow-[inset_0_0_14px_rgba(35,230,255,0.18),0_0_14px_rgba(35,230,255,0.28)] transition-transform hover:-translate-y-0.5"
              >
                Browse Boxes
              </Link>
            </div>

            <div className="mt-10 flex items-end justify-center gap-3 sm:gap-5">
              {fan.map((card, i) => {
                const tilt = i === 0 ? -8 : i === fan.length - 1 && fan.length > 1 ? 8 : 0;
                return (
                  <img
                    key={card ? `${card.name}-${i}` : `back-${i}`}
                    src={card?.image || DEFAULT_CARD_BACK_SRC}
                    alt={card?.name || 'PullForge card back'}
                    className="h-[132px] w-[92px] rounded-lg border border-white/15 object-cover shadow-[0_12px_30px_rgba(0,0,0,0.55)] sm:h-[176px] sm:w-[124px]"
                    style={{ transform: `rotate(${tilt}deg) translateY(${tilt ? 8 : 0}px)` }}
                  />
                );
              })}
            </div>
          </div>
        </ForgeFrame>
      </header>

      <LiveTicker pulls={pulls} />

      <section className="px-4 py-20 sm:px-6">
        <div className="mb-12 text-center">
          <p className="font-jp text-sm tracking-[0.4em] text-[#8b5cf6]">特徴 — FEATURES</p>
          <h2 className="mt-2 font-orbitron text-3xl tracking-[0.18em] sm:text-4xl">FORGED IN NEON</h2>
        </div>
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature) => (
            <ForgeFrame key={feature.title}>
              <div className="relative px-5 py-7">
                <span className="pointer-events-none absolute bottom-1 right-2 font-jp text-6xl font-black text-[#8b5cf6]/15">{feature.mark}</span>
                <h3 className="font-orbitron text-sm tracking-[0.16em] text-[#23e6ff]">{feature.title}</h3>
                <p className="mt-1 font-jp text-xs tracking-[0.25em] text-[#ff2ea6]">{feature.jp}</p>
                <p className="mt-4 text-sm leading-relaxed text-[#9a94b8]">{feature.body}</p>
              </div>
            </ForgeFrame>
          ))}
        </div>
      </section>

      <section className="px-4 py-8 sm:px-6">
        <div className="mb-12 text-center">
          <p className="font-jp text-sm tracking-[0.4em] text-[#8b5cf6]">バトルモード — BATTLE MODES</p>
          <h2 className="mt-2 font-orbitron text-3xl tracking-[0.18em] sm:text-4xl">CHOOSE YOUR DUEL</h2>
        </div>
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {MODES.map((mode) => (
            <ForgeFrame key={mode.title}>
              <div className="px-5 py-8 text-center">
                <span className="block font-jp text-4xl font-black" style={{ color: mode.color, textShadow: `0 0 18px ${mode.color}` }}>{mode.kanji}</span>
                <h3 className="mt-3 font-orbitron text-sm tracking-[0.2em]">{mode.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#9a94b8]">{mode.desc}</p>
                <span className="mt-4 inline-block border px-3 py-1 font-orbitron text-[0.6rem] tracking-[0.18em]" style={{ color: mode.color, borderColor: mode.color }}>{mode.tag}</span>
              </div>
            </ForgeFrame>
          ))}
        </div>
      </section>

      {boxes.length > 0 && (
        <section className="px-4 py-16 sm:px-6">
          <div className="mb-12 text-center">
            <p className="font-jp text-sm tracking-[0.4em] text-[#8b5cf6]">ボックス — BOXES</p>
            <h2 className="mt-2 font-orbitron text-3xl tracking-[0.18em] sm:text-4xl">LIVE IN THE DISTRICT</h2>
          </div>
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-5 sm:grid-cols-3">
            {boxes.map((box) => (
              <Link key={box.id} href={`/open/${box.id}`} className="block transition-transform hover:-translate-y-1">
                <ForgeFrame>
                  <div className="px-4 py-3 font-orbitron text-xs tracking-[0.16em] text-[#b7b1cf]">{box.name}</div>
                  <div className="relative aspect-video bg-[#05040c]">
                    <img src={box.imageUrl} alt={box.name} className="absolute inset-0 h-full w-full object-cover" />
                    <span className="absolute bottom-2 right-2 bg-[#ff2ea6] px-2 py-1 font-orbitron text-xs font-bold text-[#14041f]">
                      {box.price.toLocaleString()} coins
                    </span>
                  </div>
                </ForgeFrame>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="px-4 py-12 sm:px-6">
        <ForgeFrame className="mx-auto max-w-5xl">
          <div className="grid grid-cols-2 lg:grid-cols-4">
            {[
              [stats.packsRipped, 'Packs Ripped', '開封数'],
              [stats.battlesFought, 'Battles Fought', 'バトル数'],
              [stats.collectors, 'Collectors', '収集家'],
              [stats.liveBoxes, 'Live Boxes', 'ボックス'],
            ].map(([num, label, jp]) => (
              <div key={label} className="px-4 py-8 text-center">
                <div className="bg-gradient-to-b from-white to-[#23e6ff] bg-clip-text font-orbitron text-4xl font-black text-transparent">{num}</div>
                <div className="mt-1 text-[0.68rem] uppercase tracking-[0.2em] text-[#9a94b8]">{label}</div>
                <div className="mt-1 font-jp text-xs tracking-[0.2em] text-[#ff2ea6]">{jp}</div>
              </div>
            ))}
          </div>
        </ForgeFrame>
      </section>

      <section className="px-4 pb-8 pt-6 sm:px-6">
        <ForgeFrame className="mx-auto max-w-3xl">
          <div className="px-6 py-14 text-center">
            <p className="font-jp text-sm tracking-[0.4em] text-[#23e6ff]">参加する — JOIN THE FORGE</p>
            <h2 className="mt-3 font-orbitron text-2xl tracking-[0.14em] sm:text-3xl">THE DISTRICT NEEDS NEW COLLECTORS</h2>
            <p className="mt-3 text-[#9a94b8]">Sign up and start ripping tonight.</p>
            <Link
              href="/register"
              className="mt-7 inline-flex bg-gradient-to-r from-[#ff2ea6] to-[#ff6ec4] px-8 py-3.5 font-orbitron text-sm font-bold uppercase tracking-[0.18em] text-[#14041f] shadow-[0_0_26px_rgba(255,46,166,0.75)]"
            >
              Claim Beta Access
            </Link>
            <p className="mt-4 text-sm text-[#9a94b8]">New collectors start with <b className="text-[#e8b34b]">1,000 coins</b>.</p>
          </div>
        </ForgeFrame>
        <p className="pt-8 text-center text-xs tracking-wide text-[#6e6888]">
          <Link href="/?design=classic" className="underline decoration-[#23e6ff]/40 underline-offset-4 hover:text-[#23e6ff]">
            Previous design
          </Link>
        </p>
      </section>
    </div>
  );
}
