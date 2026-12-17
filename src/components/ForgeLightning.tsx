export type ForgeBolt = {
  d: string;
  color: string;
  delay: number;
  duration: number;
  branches?: string[];
};

function jagged(seed: number, x0: number, y0: number, x1: number, y1: number, steps: number, jag: number): string {
  let s = seed % 2147483646;
  if (s <= 0) s = 1;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const pts = [`M${Math.round(x0)} ${Math.round(y0)}`];
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t + (rand() - 0.5) * jag;
    const y = y0 + (y1 - y0) * t + (rand() - 0.5) * jag * 0.45;
    pts.push(`L${Math.round(x)} ${Math.round(y)}`);
  }
  pts.push(`L${Math.round(x1)} ${Math.round(y1)}`);
  return pts.join(' ');
}

export function makeBolt(
  seed: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  delay: number,
  duration: number,
): ForgeBolt {
  const main = jagged(seed, x0, y0, x1, y1, 14, Math.hypot(x1 - x0, y1 - y0) * 0.16);
  const mid = jagged(seed + 17, x0 + (x1 - x0) * 0.42, y0 + (y1 - y0) * 0.42, x1 + (y0 - y1) * 0.28, y1 * 0.72 + y0 * 0.28, 7, 70);
  const fork = jagged(seed + 41, x0 + (x1 - x0) * 0.68, y0 + (y1 - y0) * 0.68, x0 + (x1 - x0) * 0.95, y0 + (y1 - y0) * 0.5, 6, 54);
  return { d: main, color, delay, duration, branches: [mid, fork] };
}

export function ForgeLightning({
  bolts,
  viewBox,
  className,
  glowId,
}: {
  bolts: ForgeBolt[];
  viewBox: string;
  className?: string;
  glowId: string;
}) {
  return (
    <svg className={className} viewBox={viewBox} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <filter id={glowId} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="3.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="blur" />
          </feMerge>
        </filter>
      </defs>
      {bolts.map((bolt) => {
        const timing = { animationDelay: `${bolt.delay}s`, animationDuration: `${bolt.duration}s` };
        return (
          <g key={bolt.d}>
            <path className="forge-idle" d={bolt.d} stroke={bolt.color} />
            <path className="forge-bloom" pathLength={1} d={bolt.d} stroke={bolt.color} filter={`url(#${glowId})`} style={timing} />
            <path className="forge-body" pathLength={1} d={bolt.d} stroke={bolt.color} style={timing} />
            <path className="forge-core" pathLength={1} d={bolt.d} style={timing} />
            <path className="forge-spark" pathLength={1} d={bolt.d} style={timing} />
            {bolt.branches?.map((branch) => (
              <g key={branch}>
                <path className="forge-idle" d={branch} stroke={bolt.color} strokeWidth={0.8} opacity={0.16} />
                <path className="forge-branch" pathLength={1} d={branch} stroke={bolt.color} style={timing} />
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
