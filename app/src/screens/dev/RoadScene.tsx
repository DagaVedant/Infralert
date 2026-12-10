type Box = { x: number; y: number; w: number; h: number };

type RoadSceneProps = {
  label: string;
  detection?: { label: string; box: Box } | null;
};

export function RoadScene({ label, detection }: RoadSceneProps) {
  return (
    <svg className="road-scene" viewBox="0 0 330 140" role="img" aria-label={label}>
      <rect width="330" height="60" fill="var(--bg)" />
      <rect x="0" y="60" width="330" height="80" fill="var(--muted)" />
      <polygon points="120,60 210,60 260,140 70,140" fill="var(--ink)" opacity="0.25" />
      <polygon points="140,60 190,60 250,140 80,140" fill="var(--muted)" />
      <g stroke="var(--bg)" strokeWidth="4" strokeDasharray="14 12">
        <line x1="165" y1="62" x2="165" y2="140" />
      </g>
      <path
        d="M200 108 L214 96 L232 100 L238 114 L228 126 L208 122 Z"
        fill="var(--ink)"
      />
      {detection ? (
        <>
          <rect
            x={detection.box.x}
            y={detection.box.y}
            width={detection.box.w}
            height={detection.box.h}
            fill="none"
            stroke="var(--warn)"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
          <rect
            x={detection.box.x}
            y={detection.box.y - 18}
            width={Math.max(94, detection.label.length * 8)}
            height="16"
            rx="3"
            fill="var(--warn)"
          />
          <text
            x={detection.box.x + 6}
            y={detection.box.y - 6}
            fontFamily="ui-monospace, monospace"
            fontSize="12"
            fontWeight="600"
            fill="var(--ink)"
          >
            {detection.label}
          </text>
        </>
      ) : null}
    </svg>
  );
}
