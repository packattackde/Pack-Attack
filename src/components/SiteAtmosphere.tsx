import { ForgeLightning, makeBolt } from '@/components/ForgeLightning';

const BOLTS = [
  makeBolt(11, 20, 10, 280, 820, '#ff4ad4', 0, 6.8),
  makeBolt(29, 1420, 20, 1120, 780, '#23e6ff', 1.7, 8.4),
  makeBolt(47, 40, 890, 340, 80, '#7af3ff', 3.1, 7.2),
  makeBolt(63, 1400, 860, 1080, 60, '#ff2ea6', 0.9, 9.1),
  makeBolt(81, 620, 0, 860, 640, '#ff7ad8', 4.4, 6.2),
  makeBolt(97, 500, 900, 760, 160, '#23e6ff', 2.4, 8.8),
  makeBolt(113, 980, 0, 760, 520, '#ff4ad4', 5.2, 7.6),
  makeBolt(131, 180, 460, 40, 40, '#ff2ea6', 3.8, 5.9),
];

export function SiteAtmosphere() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <ForgeLightning bolts={BOLTS} viewBox="0 0 1440 900" glowId="forge-glow-site" className="h-full w-full" />
    </div>
  );
}
