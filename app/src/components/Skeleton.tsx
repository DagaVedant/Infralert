type SkeletonProps = {
  rows?: number;
};

export function Skeleton({ rows = 4 }: SkeletonProps) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="skeleton__block"
          style={{
            height: i === 0 ? 56 : 44,
            width: i % 3 === 0 ? '92%' : '100%',
          }}
        />
      ))}
    </div>
  );
}
