const STYLES: Record<string, string> = {
  delivered: "bg-moss-soft text-moss",
  shipped: "bg-[#e6ecf7] text-[#2f4a7a]",
  processing: "bg-[#fbf0dc] text-[#8a5a12]",
  pending: "bg-paper-2 text-muted",
  cancelled: "bg-[#f7e4e1] text-[#a33a26]",
  paid: "bg-moss-soft text-moss",
  refunded: "bg-[#f7e4e1] text-[#a33a26]",
  unfulfilled: "bg-paper-2 text-muted",
  active: "bg-moss-soft text-moss",
  draft: "bg-[#fbf0dc] text-[#8a5a12]",
  archived: "bg-paper-2 text-muted",
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const key = status.toLowerCase();
  return <span className={`pill ${STYLES[key] ?? "bg-paper-2 text-muted"}`}>{label ?? status}</span>;
}
