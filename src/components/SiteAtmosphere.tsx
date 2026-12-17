import { ForgeLightning, makeBolt } from '@/components/ForgeLightning';

const BOLTS = [
  makeBolt(11, 20, 10, 280, 820, '#ff4ad4', 0, 20),
  makeBolt(29, 1420, 20, 1120, 780, '#23e6ff', 5, 25),
  makeBolt(47, 40, 890, 340, 80, '#7af3ff', 9, 22),
  makeBolt(63, 1400, 860, 1080, 60, '#ff2ea6', 3, 27),
  makeBolt(81, 620, 0, 860, 640, '#ff7ad8', 13, 19),
  makeBolt(97, 500, 900, 760, 160, '#23e6ff', 7, 26),
  makeBolt(113, 980, 0, 760, 520, '#ff4ad4', 16, 23),
  makeBolt(131, 180, 460, 40, 40, '#ff2ea6', 11, 18),
];

export function SiteAtmosphere() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <ForgeLightning bolts={BOLTS} viewBox="0 0 1440 900" glowId="forge-glow-site" className="h-full w-full" />
    </div>
  );
}
