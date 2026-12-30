import { useMemo, useRef, useState } from "react";
import type { LayoutSection, StoreLayout } from "../../lib/types";
import type { LayoutEditor } from "./use-layout-editor";
import { buildBlueprintLayout, PAGE_BLUEPRINTS, SECTION_PATTERNS } from "./library";
import { evaluateMathExpression, parseLayoutCode } from "./layout-code";
import { FreeformEditor } from "./FreeformEditor";

type ToolTab = "freeform" | "blueprints" | "patterns" | "code" | "math";

function newId(type: string, taken: Set<string>): string {
  const stem = type.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 18) || "section";
  let id = stem;
  let suffix = 2;
  while (taken.has(id)) {
    id = `${stem}-${suffix++}`;
  }
  return id.slice(0, 32);
}

function mergePattern(layout: StoreLayout, type: string, props: LayoutSection["props"]): StoreLayout {
  if (layout.sections.length >= 24) throw new Error("This page has reached the 24-section limit. Remove a section first.");
  const taken = new Set(layout.sections.map((section) => section.id));
  const section: LayoutSection = { id: newId(type, taken), type, visible: true, props: structuredClone(props) };
  return { ...layout, sections: [...layout.sections, section] };
}

export function BuildLab({ editor }: { editor: LayoutEditor }) {
  const [tab, setTab] = useState<ToolTab>("blueprints");
  const [code, setCode] = useState(() => JSON.stringify(editor.layout, null, 2));
  const [codeMessage, setCodeMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [formula, setFormula] = useState("min(8, 2 * 3)");
  const [formulaMessage, setFormulaMessage] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const filteredPatterns = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return SECTION_PATTERNS.filter((item) =>
      !needle || `${item.name} ${item.group} ${item.description}`.toLowerCase().includes(needle),
    );
  }, [query]);

  const applyBlueprint = (id: string) => {
    const blueprint = PAGE_BLUEPRINTS.find((item) => item.id === id);
    if (!blueprint) return;
    const layout = buildBlueprintLayout(blueprint);
    editor.replaceLayout(layout);
    editor.select(null);
    setCode(JSON.stringify(layout, null, 2));
    setCodeMessage({ kind: "success", text: `Applied “${blueprint.name}” to the canvas. Review it, then save the page.` });
  };

  const addPattern = (id: string) => {
    const item = SECTION_PATTERNS.find((entry) => entry.id === id);
    if (!item) return;
    try {
      const layout = mergePattern(editor.layout, item.type, item.props);
      editor.replaceLayout(layout);
      setCodeMessage({ kind: "success", text: `Added “${item.name}” to the bottom of the page.` });
    } catch (error) {
      setCodeMessage({ kind: "error", text: error instanceof Error ? error.message : "Could not add this pattern." });
    }
  };

  const refreshCode = () => {
    setCode(JSON.stringify(editor.layout, null, 2));
    setCodeMessage({ kind: "success", text: "Code refreshed from the visual canvas." });
  };

  const applyCode = () => {
    const result = parseLayoutCode(code);
    if (!result.ok) {
      setCodeMessage({ kind: "error", text: result.message });
      return;
    }
    editor.replaceLayout(result.layout);
    editor.select(null);
    setCode(JSON.stringify(result.layout, null, 2));
    setCodeMessage({
      kind: "success",
      text: `Applied and validated ${result.layout.sections.length} sections${result.formulaCount ? ` and evaluated ${result.formulaCount} maths expression(s)` : ""}. Save the page to publish the changes.`,
    });
  };

  const exportCode = () => {
    const blob = new Blob([JSON.stringify(editor.layout, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "elberto-store-layout.json";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const source = await file.text();
      const result = parseLayoutCode(source);
      if (!result.ok) {
        setCodeMessage({ kind: "error", text: result.message });
        setCode(source);
        return;
      }
      editor.replaceLayout(result.layout);
      editor.select(null);
      setCode(JSON.stringify(result.layout, null, 2));
      setCodeMessage({ kind: "success", text: `Imported and validated ${result.layout.sections.length} sections. Save the page to keep them.` });
      setTab("code");
    } catch {
      setCodeMessage({ kind: "error", text: "The file could not be read." });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const calculate = () => {
    try {
      const result = evaluateMathExpression(formula);
      setFormulaMessage(`= ${Number.isInteger(result) ? result : Number(result.toFixed(6))}`);
    } catch (error) {
      setFormulaMessage(error instanceof Error ? error.message : "Invalid expression.");
    }
  };

  return (
    <section className="st-buildlab" aria-label="Advanced build tools">
      <div className="st-buildlab-heading">
        <p className="st-buildlab-kicker">ADVANCED WORKSPACE</p>
        <h2>Build Lab</h2>
        <p>Start from a blueprint, drop in patterns, or edit the layout as code.</p>
      </div>
      <div className="st-buildlab-tabs" role="tablist" aria-label="Build Lab tools">
        {([
          ["freeform", "Freeform"],
          ["blueprints", "Blueprints"],
          ["patterns", "Patterns"],
          ["code", "Code"],
          ["math", "Math"],
        ] as [ToolTab, string][]).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {codeMessage ? (
        <div className={`st-buildlab-message is-${codeMessage.kind}`} role={codeMessage.kind === "error" ? "alert" : "status"}>
          {codeMessage.text}
          <button type="button" onClick={() => setCodeMessage(null)} aria-label="Dismiss message">×</button>
        </div>
      ) : null}

      {tab === "freeform" ? <FreeformEditor editor={editor} /> : null}

      {tab === "blueprints" ? (
        <div className="st-buildlab-content">
          <p className="st-buildlab-help">Blueprints replace the current unsaved canvas. Undo restores the previous layout.</p>
          {PAGE_BLUEPRINTS.map((item) => (
            <article className="st-blueprint" key={item.id}>
              <div className="st-blueprint-top">
                <span>{item.tone}</span>
                <span>{item.sections.length} sections</span>
              </div>
              <h3>{item.name}</h3>
              <p>{item.description}</p>
              <button type="button" className="st-btn st-btn-primary" onClick={() => applyBlueprint(item.id)}>Use blueprint</button>
            </article>
          ))}
        </div>
      ) : null}

      {tab === "patterns" ? (
        <div className="st-buildlab-content">
          <input className="st-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search 28 section patterns" aria-label="Search section patterns" />
          <p className="st-buildlab-help">Patterns append a preconfigured section to the current page.</p>
          {filteredPatterns.map((item) => (
            <article className="st-pattern" key={item.id}>
              <div><span>{item.group}</span><h3>{item.name}</h3><p>{item.description}</p></div>
              <button type="button" className="st-btn" onClick={() => addPattern(item.id)}>Add</button>
            </article>
          ))}
          {filteredPatterns.length === 0 ? <p className="st-empty">No patterns match that search.</p> : null}
        </div>
      ) : null}

      {tab === "code" ? (
        <div className="st-buildlab-content">
          <div className="st-buildlab-toolbar">
            <button type="button" className="st-btn" onClick={refreshCode}>Sync from canvas</button>
            <button type="button" className="st-btn" onClick={exportCode}>Export JSON</button>
            <button type="button" className="st-btn" onClick={() => fileRef.current?.click()} disabled={busy}>Import JSON</button>
            <input ref={fileRef} type="file" accept=".json,application/json,text/json" hidden onChange={(event) => void importFile(event.target.files?.[0])} />
          </div>
          <p className="st-buildlab-help">Edit the actual layout document. This is declarative JSON, not arbitrary JavaScript or HTML. Use a quoted formula for integer fields, for example <code>"count": "=min(8, 2 * 3)"</code>.</p>
          <textarea className="st-code-editor" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={code} onChange={(event) => setCode(event.target.value)} aria-label="Storefront layout JSON editor" />
          <button type="button" className="st-btn st-btn-primary st-buildlab-apply" onClick={applyCode}>Validate and apply to canvas</button>
          <p className="st-buildlab-help">Applying changes only updates the unsaved canvas. Use Save page when you are ready.</p>
        </div>
      ) : null}

      {tab === "math" ? (
        <div className="st-buildlab-content">
          <p className="st-buildlab-help">Try arithmetic for layout values. Supported: + − × ÷, %, powers (^), brackets, abs, ceil, floor, round, sqrt, min, max and clamp.</p>
          <label className="st-field"><span className="st-label">Expression</span><input className="st-input st-math-input" value={formula} onChange={(event) => setFormula(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") calculate(); }} placeholder="min(8, 2 * 3)" /></label>
          <button type="button" className="st-btn st-btn-primary" onClick={calculate}>Calculate</button>
          {formulaMessage ? <output className="st-math-result" aria-live="polite">{formulaMessage}</output> : null}
          <div className="st-math-examples">
            <button type="button" onClick={() => setFormula("min(8, 2 * 3)")}>min(8, 2 * 3)</button>
            <button type="button" onClick={() => setFormula("clamp(5 * 3, 1, 12)")}>clamp(5 * 3, 1, 12)</button>
            <button type="button" onClick={() => setFormula("sqrt(144) + 2^3")}>sqrt(144) + 2^3</button>
          </div>
          <p className="st-buildlab-help">No code execution, network calls or external functions are available in the calculator.</p>
        </div>
      ) : null}
    </section>
  );
}
