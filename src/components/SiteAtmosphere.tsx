const BOLTS = [
  { d: 'M40 80 L160 220 L110 260 L240 420', color: '#ff4ad4', delay: '0s' },
  { d: 'M1400 40 L1240 200 L1300 250 L1120 430', color: '#23e6ff', delay: '1.2s' },
  { d: 'M80 700 L200 560 L140 520 L280 380', color: '#7af3ff', delay: '2s' },
  { d: 'M1360 760 L1200 600 L1260 540 L1100 400', color: '#ff2ea6', delay: '0.6s' },
  { d: 'M700 20 L760 160 L700 200 L820 360', color: '#ff7ad8', delay: '1.8s' },
];

export function SiteAtmosphere() {
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <svg className="h-full w-full opacity-70" viewBox="0 0 1440 900" preserveAspectRatio="none">
        {BOLTS.map((bolt) => (
          <g key={bolt.d}>
            <path d={bolt.d} fill="none" stroke={bolt.color} strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" opacity="0.28" />
            <path d={bolt.d} fill="none" stroke={bolt.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="forge-bolt" style={{ animationDelay: bolt.delay }} />
            <path d={bolt.d} fill="none" stroke="#fff" strokeWidth="1" strokeLinejoin="round" strokeLinecap="round" className="forge-crawl" style={{ animationDelay: bolt.delay }} />
          </g>
        ))}
      </svg>
    </div>
  );
}
