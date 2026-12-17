import { ForgeLightning, type ForgeBolt } from '@/components/ForgeLightning';

const BOLTS: ForgeBolt[] = [
  {
    d: 'M24 40 L90 130 L55 165 L150 270 L110 305 L190 430 L155 470 L240 620',
    color: '#ff4ad4',
    delay: '0s',
    branches: ['M150 270 L220 230 L200 170', 'M190 430 L270 400 L250 330'],
  },
  {
    d: 'M1410 30 L1320 140 L1360 180 L1240 300 L1285 345 L1160 500',
    color: '#23e6ff',
    delay: '1.4s',
    branches: ['M1240 300 L1160 260 L1185 190'],
  },
  {
    d: 'M60 860 L150 720 L100 680 L210 540 L165 490 L260 360',
    color: '#7af3ff',
    delay: '2.6s',
    branches: ['M210 540 L290 560 L330 500'],
  },
  {
    d: 'M1380 880 L1280 740 L1325 690 L1200 540 L1240 490 L1120 350',
    color: '#ff2ea6',
    delay: '0.8s',
    branches: ['M1200 540 L1110 580 L1060 520'],
  },
  {
    d: 'M640 8 L700 120 L650 160 L760 290 L720 330 L820 470',
    color: '#ff7ad8',
    delay: '3.5s',
    branches: ['M760 290 L840 250 L820 180'],
  },
  {
    d: 'M480 890 L540 760 L500 710 L610 560 L560 510 L670 380',
    color: '#23e6ff',
    delay: '4.4s',
    branches: ['M610 560 L690 590 L730 530'],
  },
  {
    d: 'M900 12 L860 110 L910 155 L830 280 L880 320 L800 450',
    color: '#ff4ad4',
    delay: '5.2s',
    branches: ['M830 280 L760 250 L780 180'],
  },
];

export function SiteAtmosphere() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <ForgeLightning
        bolts={BOLTS}
        viewBox="0 0 1440 900"
        glowId="forge-glow-site"
        className="h-full w-full opacity-90"
      />
    </div>
  );
}
