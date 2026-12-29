"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Check, MousePointer2, Pause, Play } from "lucide-react";

/**
 * A faux-screen walkthrough: each chapter renders a mock admin/vendor window,
 * one highlighted row and a cursor that glides between scenes. Captions advance
 * on a timer so the whole thing reads like a short screen recording. No video,
 * no external assets.
 */

type VendorNames = {
  payments?: string;
  suppliers?: string;
  email?: string;
  ai?: string;
};

type SceneRow = {
  label: string;
  chip?: string;
  done?: boolean;
};

type Chapter = {
  id: string;
  eyebrow: string;
  title: string;
  url: string;
  heading: string;
  rows: SceneRow[];
  target: number;
  targetLabel: string;
  cursor: { x: number; y: number };
  captions: string[];
};

const CAPTION_MS = 4000;

function buildChapters(vendors: VendorNames): Chapter[] {
  const payments = vendors.payments ?? "your payment provider";
  const suppliers = vendors.suppliers ?? "your supplier";
  const email = vendors.email ?? "your email provider";
  const ai = vendors.ai ?? "your AI provider";

  return [
    {
      id: "pick-stack",
      eyebrow: "Chapter 1",
      title: "Pick your stack",
      url: "your-store.com/admin/integrations",
      heading: "Integrations",
      rows: [
        { label: "Payments", chip: "Open" },
        { label: "Suppliers", chip: "Open" },
        { label: "Email", chip: "Open" },
        { label: "AI assistant", chip: "Open" },
      ],
      target: 0,
      targetLabel: "Start here",
      cursor: { x: 62, y: 26 },
      captions: [
        "This is the integrations page. Each card is one service your store can use.",
        "Start with a payment provider and one supplier. Everything else can wait until those work.",
        "Open a card to see the fields it asks for before you sign up anywhere.",
      ],
    },
    {
      id: "payment-keys",
      eyebrow: "Chapter 2",
      title: `Get your ${payments} keys`,
      url: "dashboard — API keys",
      heading: "API keys",
      rows: [
        { label: "Secret key", chip: "Copy" },
        { label: "Publishable key", chip: "Copy" },
        { label: "Webhook signing secret", chip: "Copy" },
        { label: "Test mode toggle" },
      ],
      target: 0,
      targetLabel: "Secret key",
      cursor: { x: 78, y: 20 },
      captions: [
        `Sign in to ${payments} and open its API keys page.`,
        "Copy the secret key, not the publishable one. Treat it like a password.",
        "Paste it into the payments card, save, then press the card's test button.",
      ],
    },
    {
      id: "supplier",
      eyebrow: "Chapter 3",
      title: "Connect a supplier",
      url: "supplier dashboard — API",
      heading: "API access",
      rows: [
        { label: "API credentials", chip: "Open" },
        { label: "Create API key", chip: "Create" },
        { label: "Store URL", chip: "Paste" },
        { label: "Fulfilment settings" },
      ],
      target: 1,
      targetLabel: "API key",
      cursor: { x: 70, y: 42 },
      captions: [
        `Suppliers ship on your behalf, so ${suppliers} needs a way to receive orders from your store.`,
        "Create an API key in the supplier's dashboard and save it somewhere safe before you navigate away.",
        "Paste it into the supplier card and save. Catalogue import and order sync both use it.",
      ],
    },
    {
      id: "email",
      eyebrow: "Chapter 4",
      title: "Turn on email",
      url: "email provider — API keys",
      heading: "Sending",
      rows: [
        { label: "API key", chip: "Copy" },
        { label: "Verified sender", chip: "Check" },
        { label: "Send test email", chip: "Send" },
        { label: "Bounce webhook" },
      ],
      target: 0,
      targetLabel: "API key",
      cursor: { x: 66, y: 18 },
      captions: [
        `Order confirmations and shipping updates leave through ${email}, not through the store itself.`,
        "Create an API key, copy it, and paste it into the email card.",
        "Send yourself a test email before a customer ever sees one.",
      ],
    },
    {
      id: "ai-model",
      eyebrow: "Chapter 5",
      title: "Switch the assistant to a live model",
      url: "AI provider — keys and limits",
      heading: "Model access",
      rows: [
        { label: "API key", chip: "Copy" },
        { label: "Model access", chip: "Enabled" },
        { label: "Spend limit", chip: "Set" },
        { label: "Usage this month" },
      ],
      target: 0,
      targetLabel: "API key",
      cursor: { x: 72, y: 22 },
      captions: [
        `The store's assistant runs on a placeholder until ${ai} is connected.`,
        "Paste the provider's API key into the AI card and save. It only needs read access for answers.",
        "Ask it a real question about your shop and check the answer against what you know is true.",
      ],
    },
    {
      id: "go-live",
      eyebrow: "Chapter 6",
      title: "Go live",
      url: "your-store.com/admin/integrations",
      heading: "Launch checks",
      rows: [
        { label: "Payments test", done: true },
        { label: "Supplier sync", done: true },
        { label: "Email test send", done: true },
        { label: "Assistant question", done: true },
      ],
      target: 3,
      targetLabel: "All green",
      cursor: { x: 74, y: 58 },
      captions: [
        "Work down the list: payments, one supplier, email, then the assistant.",
        "Run every test button until each card reads connected. Fix the first failure before moving on.",
        "Place one low-value real order end to end, then switch to live keys and announce.",
      ],
    },
  ];
}

function MockScene({ chapter, reduceMotion }: { chapter: Chapter; reduceMotion: boolean }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-[#e6e4dd] bg-white shadow-[0_20px_45px_-34px_rgba(22,21,15,0.5)]">
      <div className="flex items-center gap-2 border-b border-[#efede7] bg-[#f6f5f1] px-3 py-2">
        <span className="flex shrink-0 gap-1.5" aria-hidden>
          <span className="size-2 rounded-full bg-[#ded9cd]" />
          <span className="size-2 rounded-full bg-[#ded9cd]" />
          <span className="size-2 rounded-full bg-[#ded9cd]" />
        </span>
        <span className="ml-1 min-w-0 flex-1 truncate rounded-full bg-white px-2.5 py-1 text-[10px] text-muted ring-1 ring-[#e6e4dd]">
          {chapter.url}
        </span>
      </div>

      <div className="flex">
        <div className="hidden w-16 shrink-0 flex-col gap-1.5 border-r border-[#efede7] bg-[#fbfaf7] p-2 sm:flex" aria-hidden>
          <span className="h-1.5 w-9 rounded-full bg-[#e3ded3]" />
          <span className="h-1.5 w-8 rounded-full bg-[#e3ded3]" />
          <span className="h-1.5 w-10 rounded-full bg-[#e3ded3]" />
          <span className="h-1.5 w-7 rounded-full bg-[#d8d2c4]" />
          <span className="h-1.5 w-9 rounded-full bg-[#e3ded3]" />
        </div>

        <div className="relative min-h-[212px] min-w-0 flex-1 p-3 sm:p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12px] font-medium tracking-tight">{chapter.heading}</p>
            <span className="hidden h-5 w-14 rounded-full bg-[#f1eee7] sm:block" aria-hidden />
          </div>
          <div className="mt-1 h-px bg-[#efede7]" />

          <ul className="mt-2.5 space-y-1.5">
            {chapter.rows.map((row, index) => {
              const isTarget = index === chapter.target;
              return (
                <li
                  key={`${chapter.id}-${row.label}`}
                  className={`relative flex items-center justify-between gap-3 rounded-lg border px-2.5 py-2 transition-[background-color,border-color,box-shadow] duration-500 ${
                    isTarget
                      ? "border-ember/60 bg-ember-soft/60 ring-2 ring-ember/25"
                      : "border-[#efede7] bg-white"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {row.done ? (
                      <Check className="size-3 shrink-0 text-moss" aria-hidden />
                    ) : null}
                    <span className="truncate text-[11.5px] text-ink-soft">{row.label}</span>
                  </span>
                  {row.chip ? (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] ${
                        isTarget ? "bg-ember text-white" : "bg-[#f1eee7] text-muted"
                      }`}
                    >
                      {row.chip}
                    </span>
                  ) : null}
                  {isTarget ? (
                    <span className="absolute -top-2 left-2 rounded-full bg-ember px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-[0.08em] text-white">
                      {chapter.targetLabel}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <span
            aria-hidden
            className={`pointer-events-none absolute z-10 text-ink drop-shadow-[0_2px_3px_rgba(22,21,15,0.35)] ${
              reduceMotion ? "" : "transition-[left,top] duration-700 ease-out"
            }`}
            style={{ left: `${chapter.cursor.x}%`, top: `${chapter.cursor.y}%` }}
          >
            <MousePointer2 className="size-4 fill-white" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function WalkthroughPlayer({ vendors }: { vendors: VendorNames }) {
  const chapters = useMemo(() => buildChapters(vendors), [vendors]);
  const [chapterIndex, setChapterIndex] = useState(0);
  const [captionIndex, setCaptionIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduceMotion(query.matches);
    setPlaying(!query.matches);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      const chapter = chapters[chapterIndex];
      if (captionIndex < chapter.captions.length - 1) {
        setCaptionIndex((index) => index + 1);
      } else if (chapterIndex < chapters.length - 1) {
        setChapterIndex((index) => index + 1);
        setCaptionIndex(0);
      } else {
        setPlaying(false);
      }
    }, CAPTION_MS);
    return () => window.clearTimeout(timer);
  }, [playing, chapterIndex, captionIndex, chapters]);

  const chapter = chapters[chapterIndex];

  function goToChapter(next: number) {
    const clamped = Math.max(0, Math.min(chapters.length - 1, next));
    setChapterIndex(clamped);
    setCaptionIndex(0);
  }

  function togglePlay() {
    if (!playing && chapterIndex === chapters.length - 1 && captionIndex === chapter.captions.length - 1) {
      setChapterIndex(0);
      setCaptionIndex(0);
      setPlaying(true);
      return;
    }
    setPlaying((value) => !value);
  }

  return (
    <div className="admin-card mt-4 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#efede7] px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <p className="text-[10.5px] uppercase tracking-[0.16em] text-muted">
            {chapter.eyebrow} of {chapters.length}
          </p>
          <h3 className="mt-0.5 text-[15px] font-medium tracking-tight">{chapter.title}</h3>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => goToChapter(chapterIndex - 1)}
            disabled={chapterIndex === 0}
            aria-label="Previous chapter"
            className="rounded-full border border-[#e6e4dd] bg-white p-2 text-ink transition hover:border-ink/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-40"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-pressed={playing}
            aria-label={playing ? "Pause walkthrough" : "Play walkthrough"}
            className="flex items-center gap-1.5 rounded-full bg-ink px-3 py-2 text-[12px] font-medium text-white transition hover:bg-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            onClick={() => goToChapter(chapterIndex + 1)}
            disabled={chapterIndex === chapters.length - 1}
            aria-label="Next chapter"
            className="rounded-full border border-[#e6e4dd] bg-white p-2 text-ink transition hover:border-ink/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-40"
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_248px]">
        <div className="min-w-0">
          <MockScene chapter={chapter} reduceMotion={reduceMotion} />
        </div>

        <div>
          <p className="text-[10.5px] uppercase tracking-[0.12em] text-muted">Chapters</p>
          <ol className="mt-2 space-y-1">
            {chapters.map((item, index) => {
              const active = index === chapterIndex;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => goToChapter(index)}
                    aria-current={active ? "step" : undefined}
                    className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                      active ? "bg-paper-2 font-medium text-ink" : "text-muted hover:bg-paper-2/60 hover:text-ink"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold tabular ${
                        active ? "bg-ink text-white" : "bg-[#e9e5dc] text-muted"
                      }`}
                      aria-hidden
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0">
                      {item.title}
                      <span className="sr-only">{active ? " (current chapter)" : ""}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 rounded-lg bg-[#fbfaf7] px-2.5 py-2 text-[11px] leading-relaxed text-muted">
            {reduceMotion
              ? "Reduced motion is on, so chapters stay paused until you press play or pick one."
              : "Chapters play on their own. Pause any time to study a step."}
          </p>
        </div>
      </div>

      <div className="border-t border-[#efede7] bg-[#fbfaf7] px-4 py-3.5 sm:px-5">
        <div aria-live="polite" aria-atomic="true">
          <p className="min-h-[2.5rem] text-[13px] leading-relaxed text-ink">{chapter.captions[captionIndex]}</p>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" aria-hidden>
            {chapter.captions.map((caption, index) => (
              <span
                key={caption}
                className={`h-1 rounded-full transition-all duration-300 ${
                  index === captionIndex ? "w-6 bg-ink" : index < captionIndex ? "w-3 bg-line-strong" : "w-3 bg-[#e3ded3]"
                }`}
              />
            ))}
          </div>
          <p className="text-[11px] tabular text-muted">
            Caption {captionIndex + 1} of {chapter.captions.length}
            {playing ? "" : " · paused"}
          </p>
        </div>
      </div>
    </div>
  );
}
