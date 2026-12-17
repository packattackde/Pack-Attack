export type ForgeBolt = {
  d: string;
  color: string;
  delay: string;
  branches?: string[];
};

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
    <svg className={className} viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {bolts.map((bolt) => (
        <g key={bolt.d} style={{ animationDelay: bolt.delay }}>
          <path className="forge-glow" pathLength={1} d={bolt.d} stroke={bolt.color} filter={`url(#${glowId})`} style={{ animationDelay: bolt.delay }} />
          <path className="forge-core" pathLength={1} d={bolt.d} style={{ animationDelay: bolt.delay }} />
          {bolt.branches?.map((branch) => (
            <path
              key={branch}
              className="forge-branch"
              pathLength={1}
              d={branch}
              stroke={bolt.color}
              style={{ animationDelay: bolt.delay }}
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
