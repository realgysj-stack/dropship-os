import { money } from "@/lib/format";

type Point = { label: string; value: number };

function buildPath(values: number[], width: number, height: number, pad: number) {
  if (values.length === 0) return { line: "", area: "" };
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const stepX = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  const points = values.map((v, i) => {
    const x = pad + i * stepX;
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return [x, y] as const;
  });

  let line = `M ${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const midX = (px + cx) / 2;
    line += ` C ${midX},${py} ${midX},${cy} ${cx},${cy}`;
  }
  const area = `${line} L ${points[points.length - 1][0]},${height - pad} L ${points[0][0]},${height - pad} Z`;
  return { line, area };
}

export function RevenueChart({ data, height = 220 }: { data: Point[]; height?: number }) {
  const width = 720;
  const values = data.map((d) => d.value);
  const { line, area } = buildPath(values, width, height, 8);
  const max = Math.max(...values, 1);
  const ticks = [0, 0.5, 1].map((t) => Math.round(max * t));
  const every = Math.max(1, Math.ceil(data.length / 6));

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[220px] w-full" role="img" aria-label="Revenue over the last 30 days">
        <defs>
          <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#c9482b" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#c9482b" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1="8" x2={width - 8} y1={height - 8 - (t / max) * (height - 16)} y2={height - 8 - (t / max) * (height - 16)} stroke="#e6e4dd" strokeDasharray="3 5" />
            <text x={width - 8} y={height - 12 - (t / max) * (height - 16)} textAnchor="end" fontSize="9" fill="#9a968b">
              {money(t)}
            </text>
          </g>
        ))}
        <path d={area} fill="url(#revenue-fill)" />
        <path d={line} fill="none" stroke="#c9482b" strokeWidth="2" strokeLinecap="round" />
        {data.map((d, i) =>
          i % every === 0 ? (
            <text key={d.label} x={8 + (i / Math.max(1, data.length - 1)) * (width - 16)} y={height - 0} textAnchor="middle" fontSize="9" fill="#9a968b">
              {d.label}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

export function Sparkline({ values, positive = true }: { values: number[]; positive?: boolean }) {
  const width = 120;
  const height = 32;
  const { line } = buildPath(values, width, height, 2);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-8 w-[120px]" aria-hidden>
      <path d={line} fill="none" stroke={positive ? "#2f6b4a" : "#c9482b"} strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export function CategoryBars({ data }: { data: { label: string; value: number; hint?: string }[] }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-3.5">
      {data.map((d) => (
        <div key={d.label}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="font-medium">{d.label}</span>
            <span className="text-muted tabular">{d.hint ?? money(d.value)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-paper-2">
            <div className="h-full rounded-full bg-ink" style={{ width: `${Math.max(2, (d.value / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const DONUT_COLORS: Record<string, string> = {
  delivered: "#2f6b4a",
  shipped: "#4a6fa5",
  processing: "#d9a441",
  pending: "#b8b3a6",
  cancelled: "#c9482b",
};

export function StatusDonut({ data }: { data: { label: string; value: number }[] }) {
  const total = data.reduce((sum, d) => sum + d.value, 0) || 1;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex items-center gap-6">
      <svg viewBox="0 0 140 140" className="size-[140px] shrink-0" role="img" aria-label="Order status breakdown">
        <g transform="rotate(-90 70 70)">
          {data.map((d) => {
            const length = (d.value / total) * circumference;
            const dash = `${Math.max(length - 3, 0)} ${circumference - Math.max(length - 3, 0)}`;
            const el = (
              <circle
                key={d.label}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={DONUT_COLORS[d.label.toLowerCase()] ?? "#cfc8ba"}
                strokeWidth="16"
                strokeDasharray={dash}
                strokeDashoffset={-offset}
                strokeLinecap="round"
              />
            );
            offset += length;
            return el;
          })}
        </g>
        <text x="70" y="66" textAnchor="middle" fontSize="18" fill="#16150f" fontFamily="ui-serif, Georgia, serif">
          {total}
        </text>
        <text x="70" y="82" textAnchor="middle" fontSize="8" fill="#9a968b" letterSpacing="1.4">
          ORDERS
        </text>
      </svg>
      <ul className="space-y-2 text-[13px]">
        {data.map((d) => (
          <li key={d.label} className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ background: DONUT_COLORS[d.label.toLowerCase()] ?? "#cfc8ba" }} />
            <span className="capitalize text-ink-soft">{d.label}</span>
            <span className="ml-auto pl-3 text-muted tabular">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
