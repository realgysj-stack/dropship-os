import { useId } from "react";

export function Stars({ rating, size = 12 }: { rating: number; size?: number }) {
  const uid = useId();
  const rounded = Math.round(rating * 2) / 2;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = rounded >= i ? 1 : rounded >= i - 0.5 ? 0.5 : 0;
        return (
          <svg key={i} width={size} height={size} viewBox="0 0 20 20" aria-hidden>
            <defs>
              <linearGradient id={`half-${uid}-${i}`}>
                <stop offset="50%" stopColor="currentColor" />
                <stop offset="50%" stopColor="transparent" />
              </linearGradient>
            </defs>
            <path
              d="M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9 4.8 17.6l1-5.8L1.6 7.7l5.8-.8z"
              fill={fill === 1 ? "currentColor" : fill === 0.5 ? `url(#half-${uid}-${i})` : "none"}
              stroke="currentColor"
              strokeWidth={fill === 1 ? 0 : 1.2}
              opacity={fill === 0 ? 0.35 : 1}
            />
          </svg>
        );
      })}
    </span>
  );
}
