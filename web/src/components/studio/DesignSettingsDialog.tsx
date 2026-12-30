import { useEffect, useId, useRef, useState } from "react";
import type { LayoutTheme } from "../../lib/types";
import type { LayoutEditor } from "./use-layout-editor";

type Tab = "appearance" | "layout" | "accessibility";

const DEFAULT_THEME: LayoutTheme = {
  accent: "",
  mode: "light",
  backgroundEffect: "none",
  font: "sans",
  radius: "soft",
  density: "comfortable",
  contentWidth: "standard",
  sectionSpacing: "balanced",
  textScale: "normal",
  contrast: "standard",
  reduceMotion: false,
};

const PRESETS: {
  id: string;
  name: string;
  description: string;
  accent: string;
  theme: Partial<LayoutTheme>;
}[] = [
  {
    id: "clean",
    name: "Clean",
    description: "Bright, simple and clear",
    accent: "#3559e0",
    theme: { accent: "#3559e0", mode: "light", backgroundEffect: "none", font: "sans", radius: "soft", contrast: "standard" },
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Warm, considered and spacious",
    accent: "#9a5a3c",
    theme: { accent: "#9a5a3c", mode: "light", backgroundEffect: "none", font: "serif", radius: "sharp", sectionSpacing: "airy" },
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Dark with a focused accent",
    accent: "#9bb3ff",
    theme: { accent: "#9bb3ff", mode: "dark", backgroundEffect: "none", font: "sans", radius: "round", contrast: "high" },
  },
  {
    id: "bold",
    name: "Bold",
    description: "Strong colour and rounded actions",
    accent: "#d52c55",
    theme: { accent: "#d52c55", mode: "light", backgroundEffect: "none", font: "sans", radius: "round", sectionSpacing: "tight" },
  },
  {
    id: "creator-glow",
    name: "Creator Glow",
    description: "Dark canvas with a warm channel-colour halo",
    accent: "#d97732",
    theme: { mode: "dark", font: "sans", radius: "soft", backgroundEffect: "creator-glow" },
  },
  {
    id: "ignacio-flame",
    name: "Ignacio Vega",
    description: "Plum shadows, flame orange and golden light",
    accent: "#ff8125",
    theme: { accent: "#ff8125", mode: "dark", font: "sans", radius: "soft", backgroundEffect: "ignacio-flame" },
  },
];

export function DesignSettingsDialog({
  editor,
  brandColor,
  onClose,
}: {
  editor: LayoutEditor;
  brandColor: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("appearance");
  const titleId = useId();
  const descriptionId = useId();
  const accentId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  const theme = editor.layout.theme;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    (focusable()[0] ?? dialog)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, [onClose]);

  const update = (patch: Partial<LayoutTheme>) => editor.updateTheme(patch);

  return (
    <div
      className="st-settings-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="st-settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="st-settings-head">
          <div>
            <p className="st-settings-kicker">STORE DESIGN</p>
            <h2 id={titleId}>Settings</h2>
            <p id={descriptionId}>Make the whole shop feel right. Changes preview instantly and save with your page.</p>
          </div>
          <button type="button" className="st-settings-close" onClick={onClose} aria-label="Close design settings">
            <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="st-settings-tabs" role="tablist" aria-label="Design settings categories">
          {([
            ["appearance", "Appearance"],
            ["layout", "Layout"],
            ["accessibility", "Accessibility"],
          ] as [Tab, string][]).map(([id, label]) => (
            <button
              type="button"
              role="tab"
              key={id}
              aria-selected={tab === id}
              aria-controls="st-settings-panel"
              className={`st-settings-tab${tab === id ? " is-active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="st-settings-content" id="st-settings-panel" role="tabpanel" aria-label={tab}>
          {tab === "appearance" ? (
            <>
              <section className="st-settings-section">
                <div className="st-settings-section-head">
                  <h3>Start with a style</h3>
                  <p>Pick a direction, then make it your own.</p>
                </div>
                <div className="st-style-presets">
                  {PRESETS.map((preset) => {
                    const presetAccent = preset.id === "creator-glow" ? (brandColor || theme.accent || preset.accent) : preset.accent;
                    const presetTheme = preset.id === "creator-glow" ? { ...preset.theme, accent: brandColor || theme.accent || preset.accent } : preset.theme;
                    const backgroundMatches = preset.id === "creator-glow"
                      ? theme.backgroundEffect === "creator-glow"
                      : preset.id === "ignacio-flame"
                        ? theme.backgroundEffect === "ignacio-flame"
                        : theme.backgroundEffect === "none";
                    return (
                    <button
                      type="button"
                      key={preset.id}
                      className="st-style-preset"
                      aria-pressed={theme.accent === presetAccent && theme.mode === preset.theme.mode && theme.font === preset.theme.font && backgroundMatches}
                      onClick={() => update(presetTheme)}
                    >
                      <span className={`st-style-preset-preview is-${preset.id}`}>
                        <span style={{ background: presetAccent }} />
                        <span />
                        <span />
                      </span>
                      <span className="st-style-preset-copy">
                        <strong>{preset.name}</strong>
                        <small>{preset.description}</small>
                      </span>
                    </button>
                    );
                  })}
                </div>
              </section>

              <section className="st-settings-section">
                <div className="st-settings-section-head">
                  <h3>Brand appearance</h3>
                  <p>These choices apply across the whole storefront.</p>
                </div>
                <div className="st-settings-field">
                  <label htmlFor={accentId}>Accent colour</label>
                  <div className="st-settings-color-row">
                    <input
                      id={accentId}
                      type="color"
                      value={theme.accent || brandColor || "#252525"}
                      onChange={(event) => update({ accent: event.target.value })}
                    />
                    <span>{theme.accent || "Using your shop's brand colour"}</span>
                    {theme.accent ? (
                      <button type="button" className="st-settings-text-button" onClick={() => update({ accent: "" })}>
                        Use brand colour
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="st-settings-grid">
                  <label className="st-settings-field">
                    <span>Colour mode</span>
                    <select value={theme.mode} onChange={(event) => update({ mode: event.target.value as LayoutTheme["mode"] })}>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </label>
                  <label className="st-settings-field">
                    <span>Typeface</span>
                    <select value={theme.font} onChange={(event) => update({ font: event.target.value as LayoutTheme["font"] })}>
                      <option value="sans">Modern sans</option>
                      <option value="serif">Editorial serif</option>
                      <option value="mono">Monospace</option>
                    </select>
                  </label>
                  <label className="st-settings-field">
                    <span>Background effect</span>
                    <select value={theme.backgroundEffect} onChange={(event) => update({ backgroundEffect: event.target.value as LayoutTheme["backgroundEffect"] })}>
                      <option value="none">Plain</option>
                      <option value="creator-glow">Creator Glow</option>
                      <option value="ignacio-flame">Ignacio Vega</option>
                    </select>
                  </label>
                  <label className="st-settings-field">
                    <span>Corner style</span>
                    <select value={theme.radius} onChange={(event) => update({ radius: event.target.value as LayoutTheme["radius"] })}>
                      <option value="sharp">Sharp</option>
                      <option value="soft">Soft</option>
                      <option value="round">Rounded</option>
                    </select>
                  </label>
                </div>
              </section>
            </>
          ) : null}

          {tab === "layout" ? (
            <section className="st-settings-section">
              <div className="st-settings-section-head">
                <h3>Page layout</h3>
                <p>Choose how wide and how spacious your pages feel.</p>
              </div>
              <div className="st-settings-grid">
                <label className="st-settings-field">
                  <span>Content width</span>
                  <select value={theme.contentWidth} onChange={(event) => update({ contentWidth: event.target.value as LayoutTheme["contentWidth"] })}>
                    <option value="standard">Standard</option>
                    <option value="wide">Wide</option>
                    <option value="full">Full width</option>
                  </select>
                </label>
                <label className="st-settings-field">
                  <span>Space between sections</span>
                  <select value={theme.sectionSpacing} onChange={(event) => update({ sectionSpacing: event.target.value as LayoutTheme["sectionSpacing"] })}>
                    <option value="tight">Compact</option>
                    <option value="balanced">Balanced</option>
                    <option value="airy">Spacious</option>
                  </select>
                </label>
                <label className="st-settings-field">
                  <span>Product and card spacing</span>
                  <select value={theme.density} onChange={(event) => update({ density: event.target.value as LayoutTheme["density"] })}>
                    <option value="compact">Compact</option>
                    <option value="comfortable">Comfortable</option>
                  </select>
                </label>
              </div>
              <div className="st-settings-tip">
                <strong>Tip</strong>
                <span>Use full width for large images. Standard width keeps reading and product details easier to scan.</span>
              </div>
            </section>
          ) : null}

          {tab === "accessibility" ? (
            <section className="st-settings-section">
              <div className="st-settings-section-head">
                <h3>Make your shop easier to use</h3>
                <p>These settings change the customer-facing shop, not just this editor.</p>
              </div>
              <div className="st-settings-grid">
                <label className="st-settings-field">
                  <span>Text size</span>
                  <select value={theme.textScale} onChange={(event) => update({ textScale: event.target.value as LayoutTheme["textScale"] })}>
                    <option value="normal">Normal</option>
                    <option value="large">Large</option>
                    <option value="largest">Extra large</option>
                  </select>
                </label>
                <label className="st-settings-field">
                  <span>Text contrast</span>
                  <select value={theme.contrast} onChange={(event) => update({ contrast: event.target.value as LayoutTheme["contrast"] })}>
                    <option value="standard">Standard</option>
                    <option value="high">High contrast</option>
                  </select>
                </label>
              </div>
              <label className="st-settings-toggle">
                <span>
                  <strong>Reduce motion</strong>
                  <small>Limit transitions and animations for visitors who prefer less movement.</small>
                </span>
                <input type="checkbox" checked={theme.reduceMotion} onChange={(event) => update({ reduceMotion: event.target.checked })} />
              </label>
            </section>
          ) : null}
        </div>

        <footer className="st-settings-footer">
          <div className="st-settings-footer-copy">
            <strong>Not published yet</strong>
            <span>Changes are in your preview. Select Save page when you're ready to publish them.</span>
          </div>
          <div className="st-settings-footer-actions">
            <button type="button" className="st-btn" onClick={() => update(DEFAULT_THEME)}>Reset design</button>
            <button type="button" className="st-btn st-btn-primary" onClick={onClose}>Done</button>
          </div>
        </footer>
      </section>
    </div>
  );
}
