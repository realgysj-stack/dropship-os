"use client";

import { useState } from "react";

export function ProductGallery({ images, title }: { images: string[]; title: string }) {
  const gallery = images.filter((src) => Boolean(src));
  const [active, setActive] = useState(0);
  const current = gallery[Math.min(active, gallery.length - 1)];

  return (
    <div className="grid gap-3 sm:grid-cols-[76px_1fr]">
      <div className="order-2 flex gap-3 overflow-x-auto sm:order-1 sm:flex-col sm:overflow-visible">
        {gallery.map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            onClick={() => setActive(i)}
            aria-label={`View image ${i + 1}`}
            aria-pressed={active === i}
            className={`shrink-0 overflow-hidden rounded-xl border transition ${
              active === i ? "border-ink" : "border-line hover:border-line-strong"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="size-[72px] object-cover" />
          </button>
        ))}
      </div>
      <div className="order-1 overflow-hidden rounded-3xl border border-line bg-paper-2 sm:order-2">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current} alt={title} className="aspect-square w-full object-cover" />
        ) : (
          <div className="grid aspect-square w-full place-items-center bg-paper-2 text-[12px] uppercase tracking-[0.18em] text-muted">
            No image yet
          </div>
        )}
      </div>
    </div>
  );
}
