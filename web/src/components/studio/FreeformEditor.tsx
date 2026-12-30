import { useEffect, useMemo, useState } from "react";
import type { FreeformDocument, FreeformNode, FreeformNodeType, FreeformScalar } from "../../lib/types";
import type { LayoutEditor } from "./use-layout-editor";

const NODE_TYPES: { type: FreeformNodeType; label: string; hint: string }[] = [
  { type: "container", label: "Container", hint: "Stack and group elements" },
  { type: "grid", label: "Grid", hint: "Responsive columns" },
  { type: "card", label: "Card", hint: "Surface with padding and shadow" },
  { type: "heading", label: "Heading", hint: "Large display text" },
  { type: "text", label: "Text", hint: "Paragraph copy" },
  { type: "image", label: "Image", hint: "External or hosted image URL" },
  { type: "button", label: "Button", hint: "Clickable call to action" },
  { type: "badge", label: "Badge", hint: "Small label or tag" },
  { type: "divider", label: "Divider", hint: "Thin visual separator" },
  { type: "spacer", label: "Spacer", hint: "Control vertical rhythm" },
  { type: "shape", label: "Shape", hint: "Colour block or decorative shape" },
];
const CONTAINERS = new Set<FreeformNodeType>(["container", "grid", "card"]);

function makeId(type: string): string {
  return `${type}-${Math.random().toString(36).slice(2, 7)}`;
}

function defaults(type: FreeformNodeType): Record<string, FreeformScalar> {
  switch (type) {
    case "container": return { width: 100, padding: 24, gap: 16, direction: "column", background: "#ffffff", radius: 16 };
    case "grid": return { width: 100, padding: 16, gap: 16, columns: 2, background: "#ffffff", radius: 12 };
    case "card": return { width: 100, padding: 20, gap: 12, direction: "column", background: "#f4f0eb", radius: 18, shadow: "soft" };
    case "heading": return { text: "Your headline", fontSize: 40, fontWeight: "800", textAlign: "left", color: "#19151d" };
    case "text": return { text: "Write your copy here.", fontSize: 16, color: "#514b55" };
    case "image": return { src: "", alt: "Describe the image", minHeight: 220, objectFit: "cover", radius: 14 };
    case "button": return { text: "Shop now", href: "/products", background: "#ff6a1a", color: "#ffffff", padding: 14, radius: 999, fontWeight: "700" };
    case "badge": return { text: "NEW", background: "#ff6a1a", color: "#ffffff", padding: 7, radius: 999, fontSize: 12, fontWeight: "800" };
    case "divider": return { borderColor: "#ded8d0", borderWidth: 1 };
    case "spacer": return { minHeight: 40 };
    case "shape": return { background: "#ff6a1a", width: 34, minHeight: 120, radius: 24 };
    default: return {};
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normaliseDraftNodes(raw: unknown, depth = 0, budget = { count: 0 }): FreeformNode[] {
  if (!Array.isArray(raw) || depth > 5) return [];
  const result: FreeformNode[] = [];
  for (const entry of raw.slice(0, 16)) {
    if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.type !== "string" || !NODE_TYPES.some((item) => item.type === entry.type)) continue;
    budget.count += 1;
    if (budget.count > 48) break;
    const type = entry.type as FreeformNodeType;
    const rawProps = isRecord(entry.props) ? entry.props : {};
    const props: Record<string, FreeformScalar> = {};
    for (const [key, value] of Object.entries(rawProps)) {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") props[key] = value;
    }
    const children = CONTAINERS.has(type) ? normaliseDraftNodes(entry.children, depth + 1, budget) : [];
    result.push({ id: entry.id, type, props, children });
  }
  return result;
}
function parseDocument(source: unknown): FreeformDocument {
  try {
    const parsed: unknown = typeof source === "string" ? JSON.parse(source) : source;
    if (!isRecord(parsed) || !Array.isArray(parsed.nodes)) return { version: 1, nodes: [] };
    return { version: 1, nodes: normaliseDraftNodes(parsed.nodes) };
  } catch {
    return { version: 1, nodes: [] };
  }
}

function updateTree(nodes: FreeformNode[], id: string, update: (node: FreeformNode) => FreeformNode): FreeformNode[] {
  return nodes.map((node) => node.id === id ? update(node) : { ...node, children: updateTree(node.children ?? [], id, update) });
}
function removeTree(nodes: FreeformNode[], id: string): FreeformNode[] {
  return nodes.filter((node) => node.id !== id).map((node) => ({ ...node, children: removeTree(node.children ?? [], id) }));
}
function appendToTree(nodes: FreeformNode[], parentId: string, child: FreeformNode): FreeformNode[] {
  return nodes.map((node) => node.id === parentId
    ? { ...node, children: [...(node.children ?? []), child] }
    : { ...node, children: appendToTree(node.children ?? [], parentId, child) });
}
function moveSibling(nodes: FreeformNode[], id: string, delta: number): FreeformNode[] {
  const index = nodes.findIndex((node) => node.id === id);
  if (index >= 0) {
    const target = index + delta;
    if (target < 0 || target >= nodes.length) return nodes;
    const copy = [...nodes];
    const [picked] = copy.splice(index, 1);
    copy.splice(target, 0, picked);
    return copy;
  }
  return nodes.map((node) => ({ ...node, children: moveSibling(node.children ?? [], id, delta) }));
}
function duplicateId(node: FreeformNode): FreeformNode {
  return { ...node, id: makeId(node.type), props: { ...node.props }, children: node.children.map(duplicateId) };
}
function siblingCount(nodes: FreeformNode[], id: string): number | null {
  if (nodes.some((node) => node.id === id)) return nodes.length;
  for (const node of nodes) {
    const nested = siblingCount(node.children ?? [], id);
    if (nested !== null) return nested;
  }
  return null;
}
function duplicateTree(nodes: FreeformNode[], id: string): { nodes: FreeformNode[]; id: string | null } {
  for (let i = 0; i < nodes.length; i += 1) {
    if (nodes[i].id === id) {
      const copy = [...nodes];
      const duplicate = duplicateId(nodes[i]);
      copy.splice(i + 1, 0, duplicate);
      return { nodes: copy, id: duplicate.id };
    }
    const nested = duplicateTree(nodes[i].children ?? [], id);
    if (nested.id) return { nodes: nodes.map((node, at) => at === i ? { ...node, children: nested.nodes } : node), id: nested.id };
  }
  return { nodes, id: null };
}
function flatten(nodes: FreeformNode[], depth = 0): { node: FreeformNode; depth: number }[] {
  return nodes.flatMap((node) => [{ node, depth }, ...flatten(node.children ?? [], depth + 1)]);
}
function findNode(nodes: FreeformNode[], id: string | null): FreeformNode | null {
  if (!id) return null;
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children ?? [], id);
    if (nested) return nested;
  }
  return null;
}
function scalar(props: Record<string, FreeformScalar>, key: string): string {
  const value = props[key];
  return value === undefined ? "" : String(value);
}

function PropertyText({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void }) {
  return <label className="st-field"><span className="st-label">{label}</span><input className="st-input" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></label>;
}
function PropertyNumber({ label, value, min = 0, max = 1200, onChange }: { label: string; value: string; min?: number; max?: number; onChange: (value: number) => void }) {
  return <label className="st-field"><span className="st-label">{label}</span><input className="st-input" type="number" min={min} max={max} value={value} onChange={(event) => { const next = Number(event.target.value); if (event.target.value !== "" && Number.isFinite(next)) onChange(next); }} /></label>;
}
function PropertySelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <label className="st-field"><span className="st-label">{label}</span><select className="st-input" value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}
function PropertyColor({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const valid = /^#[0-9a-f]{6}$/i.test(value);
  return <label className="st-field"><span className="st-label">{label}</span><span className="st-color-field"><input type="color" value={valid ? value : "#ffffff"} onChange={(event) => onChange(event.target.value)} /><input className="st-input" value={value} placeholder="#ffffff" onChange={(event) => onChange(event.target.value)} /></span></label>;
}

export function FreeformEditor({ editor }: { editor: LayoutEditor }) {
  const canvases = editor.layout.sections.filter((section) => section.type === "designCanvas");
  const selectedCanvas = editor.selected?.type === "designCanvas" ? editor.selected : canvases[0] ?? null;
  const document = useMemo(() => parseDocument(selectedCanvas?.props.document), [selectedCanvas?.id, selectedCanvas?.props.document]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const flat = useMemo(() => flatten(document.nodes), [document]);
  const selectedNode = findNode(document.nodes, selectedNodeId);
  const docText = JSON.stringify(document, null, 2);

  useEffect(() => {
    setSelectedNodeId(null);
    setCode(docText);
  }, [selectedCanvas?.id]);

  useEffect(() => {
    if (!showCode) setCode(docText);
  }, [docText, showCode]);

  const commitNodes = (nodes: FreeformNode[]) => {
    if (!selectedCanvas) return;
    const next = { version: 1 as const, nodes };
    editor.updateProp(selectedCanvas.id, "document", JSON.stringify(next));
    setMessage("Canvas updated. Save the page to keep your changes.");
  };

  const addNode = (type: FreeformNodeType) => {
    if (!selectedCanvas) return;
    if (flat.length >= 48) {
      setMessage("This canvas has reached the 48-element limit.");
      return;
    }
    const newNode: FreeformNode = { id: makeId(type), type, props: defaults(type), children: [] };
    const parent = selectedNode && CONTAINERS.has(selectedNode.type) ? selectedNode : null;
    const selectedDepth = flat.find((entry) => entry.node.id === parent?.id)?.depth ?? 0;
    if (parent && (parent.children.length >= 16 || selectedDepth >= 4)) {
      setMessage(parent.children.length >= 16 ? "This container is full. Choose another container or add an element at the root." : "This container is at the maximum nesting depth. Add the new element at the root instead.");
      return;
    }
    if (!parent && document.nodes.length >= 16) {
      setMessage("This canvas has 16 root slots. Select a container or grid to nest another element.");
      return;
    }
    commitNodes(parent ? appendToTree(document.nodes, parent.id, newNode) : [...document.nodes, newNode]);
    setSelectedNodeId(newNode.id);
    setMessage(`Added ${type}. Select another element to keep building.`);
  };

  const updateProp = (key: string, value: FreeformScalar) => {
    if (!selectedCanvas || !selectedNode) return;
    const next = updateTree(document.nodes, selectedNode.id, (node) => ({ ...node, props: { ...node.props, [key]: value } }));
    commitNodes(next);
  };

  const deleteNode = (id: string) => {
    commitNodes(removeTree(document.nodes, id));
    setSelectedNodeId(null);
  };

  const duplicateNode = (id: string) => {
    const source = findNode(document.nodes, id);
    if (!source) return;
    const copyCount = flatten([source]).length;
    if (flat.length + copyCount > 48 || (siblingCount(document.nodes, id) ?? 16) >= 16) {
      setMessage("This canvas or container has reached its element limit.");
      return;
    }
    const result = duplicateTree(document.nodes, id);
    if (result.id) {
      commitNodes(result.nodes);
      setSelectedNodeId(result.id);
    }
  };

  const applyCode = () => {
    try {
      const parsed: unknown = JSON.parse(code);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray((parsed as { nodes?: unknown }).nodes)) {
        throw new Error("Use a document object with a nodes array.");
      }
      const next = parseDocument(parsed);
      if (next.nodes.length > 16) throw new Error("A canvas can have at most 16 root elements.");
      commitNodes(next.nodes);
      setShowCode(false);
      setSelectedNodeId(null);
      setMessage("JSON applied to the canvas. Server validation will check it again when you save.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid canvas JSON.");
    }
  };

  const applyBlueprint = (template: string) => {
    if (!selectedCanvas) return;
    const accent = editor.layout.theme.accent || "#ff6a1a";
    const nodes: FreeformNode[] = template === "hero"
      ? [
          { id: makeId("container"), type: "container", props: { width: 100, padding: 48, gap: 16, direction: "column", background: "#24102f", gradientTo: "#6a1a35", radius: 24, align: "center", textAlign: "center" }, children: [
            { id: makeId("badge"), type: "badge", props: { text: "THE NEW COLLECTION", background: accent, color: "#ffffff", radius: 999, padding: 8 }, children: [] },
            { id: makeId("heading"), type: "heading", props: { text: "MAKE YOUR MARK.", fontSize: 56, fontWeight: "800", color: "#ffffff", textAlign: "center" }, children: [] },
            { id: makeId("text"), type: "text", props: { text: "A custom composition built exactly the way you imagine it.", fontSize: 18, color: "#f3eaf5", textAlign: "center" }, children: [] },
            { id: makeId("button"), type: "button", props: { text: "Explore the collection", href: "/products", background: accent, color: "#ffffff", padding: 16, radius: 999, fontWeight: "700" }, children: [] },
          ] },
        ]
      : [
          { id: makeId("grid"), type: "grid", props: { width: 100, columns: 2, gap: 16 }, children: [
            { id: makeId("card"), type: "card", props: { width: 100, padding: 24, background: "#f5f0eb", radius: 18, shadow: "soft" }, children: [
              { id: makeId("heading"), type: "heading", props: { text: "First panel", fontSize: 26, color: "#211b23" }, children: [] },
              { id: makeId("text"), type: "text", props: { text: "Add your first message or feature.", color: "#514b55" }, children: [] },
            ] },
            { id: makeId("card"), type: "card", props: { width: 100, padding: 24, background: "#24102f", radius: 18, shadow: "soft" }, children: [
              { id: makeId("heading"), type: "heading", props: { text: "Second panel", fontSize: 26, color: "#ffffff" }, children: [] },
              { id: makeId("text"), type: "text", props: { text: "Create a second column, card or visual.", color: "#f2eaf5" }, children: [] },
            ] },
          ] },
        ];
    commitNodes(nodes);
    setSelectedNodeId(null);
    setMessage("Starter composition applied. Everything can be edited.");
  };

  if (!selectedCanvas) {
    return (
      <div className="st-buildlab-content st-freeform-empty">
        <p className="st-buildlab-help">Create a blank canvas, then place and style each element yourself. Nested containers and grids can hold other elements.</p>
        <button type="button" className="st-btn st-btn-primary" onClick={() => editor.addSection("designCanvas", editor.selectedId)}>Create freeform canvas</button>
      </div>
    );
  }

  return (
    <div className="st-buildlab-content st-freeform">
      {canvases.length > 1 ? (
        <label className="st-field">
          <span className="st-label">Canvas</span>
          <select className="st-input" value={selectedCanvas.id} onChange={(event) => { editor.select(event.target.value); setSelectedNodeId(null); }}>
            {canvases.map((canvas) => <option key={canvas.id} value={canvas.id}>{String(canvas.props.label || canvas.id)}</option>)}
          </select>
        </label>
      ) : null}
      <div className="st-freeform-intro">
        <strong>{String(selectedCanvas.props.label || "Freeform canvas")}</strong>
        <span>{flat.length}/48 elements · Add inside a selected container, grid or card.</span>
      </div>
      <div className="st-freeform-actions">
        <button type="button" className="st-btn" onClick={() => applyBlueprint("hero")}>Hero composition</button>
        <button type="button" className="st-btn" onClick={() => applyBlueprint("grid")}>Two-column grid</button>
        <button type="button" className="st-btn" onClick={() => { setShowCode((open) => !open); setCode(docText); }}>{showCode ? "Visual tools" : "Edit JSON"}</button>
      </div>
      {message ? <p className="st-freeform-message" role="status">{message}</p> : null}
      {showCode ? (
        <div className="st-freeform-code">
          <textarea className="st-code-editor" spellCheck={false} value={code} onChange={(event) => setCode(event.target.value)} aria-label="Freeform design JSON" />
          <button type="button" className="st-btn st-btn-primary" onClick={applyCode}>Apply design JSON</button>
        </div>
      ) : (
        <>
          <div className="st-freeform-group">
            <p className="st-group-title">ADD ELEMENTS</p>
            <div className="st-freeform-palette">
              {NODE_TYPES.map((item) => (
                <button key={item.type} type="button" className="st-freeform-add" title={item.hint} disabled={flat.length >= 48} onClick={() => addNode(item.type)}>
                  <span>{item.label}</span><small>+</small>
                </button>
              ))}
            </div>
          </div>
          <div className="st-freeform-group">
            <p className="st-group-title">LAYERS</p>
            {document.nodes.length === 0 ? <p className="st-empty">Canvas is empty. Add a container, heading, image or other element above.</p> : (
              <div className="st-freeform-layers">
                {flat.map(({ node, depth }) => (
                  <div key={node.id} className={`st-freeform-layer${node.id === selectedNodeId ? " is-active" : ""}`} style={{ marginLeft: depth * 12 }}>
                    <button type="button" className="st-freeform-layer-pick" onClick={() => setSelectedNodeId(node.id)}>
                      <span className="st-freeform-layer-glyph">{node.type.slice(0, 2).toUpperCase()}</span>
                      <span>{String(node.props.text || node.type)}</span>
                    </button>
                    <div className="st-freeform-layer-tools">
                      <button type="button" title="Move up" aria-label={`Move ${node.type} up`} onClick={() => commitNodes(moveSibling(document.nodes, node.id, -1))}>↑</button>
                      <button type="button" title="Move down" aria-label={`Move ${node.type} down`} onClick={() => commitNodes(moveSibling(document.nodes, node.id, 1))}>↓</button>
                      <button type="button" title="Duplicate" aria-label={`Duplicate ${node.type}`} onClick={() => duplicateNode(node.id)}>⧉</button>
                      <button type="button" title="Delete" aria-label={`Delete ${node.type}`} onClick={() => deleteNode(node.id)}>×</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          {selectedNode ? (
            <div className="st-freeform-inspector">
              <div className="st-freeform-inspector-head">
                <strong>{selectedNode.type} properties</strong>
                <span>{selectedNode.id}</span>
              </div>
              {["heading", "text", "button", "badge"].includes(selectedNode.type) ? (
                <PropertyText label={selectedNode.type === "button" ? "Button label" : selectedNode.type === "badge" ? "Badge text" : "Text content"} value={scalar(selectedNode.props, "text")} onChange={(value) => updateProp("text", value)} />
              ) : null}
              {selectedNode.type === "image" ? (
                <>
                  <PropertyText label="Image URL" value={scalar(selectedNode.props, "src")} placeholder="https://…" onChange={(value) => updateProp("src", value)} />
                  <PropertyText label="Alt text" value={scalar(selectedNode.props, "alt")} placeholder="Describe the image" onChange={(value) => updateProp("alt", value)} />
                  <PropertySelect label="Image fit" value={scalar(selectedNode.props, "objectFit") || "cover"} options={[{ value: "cover", label: "Cover" }, { value: "contain", label: "Contain" }]} onChange={(value) => updateProp("objectFit", value)} />
                </>
              ) : null}
              {selectedNode.type === "button" ? <PropertyText label="Button link" value={scalar(selectedNode.props, "href")} placeholder="/products or https://…" onChange={(value) => updateProp("href", value)} /> : null}
              {CONTAINERS.has(selectedNode.type) || selectedNode.type === "shape" ? (
                <>
                  <PropertyNumber label="Width (%)" value={scalar(selectedNode.props, "width") || "100"} min={1} max={100} onChange={(value) => updateProp("width", value)} />
                  <PropertyNumber label="Tablet width (%)" value={scalar(selectedNode.props, "tabletWidth") || scalar(selectedNode.props, "width") || "100"} min={1} max={100} onChange={(value) => updateProp("tabletWidth", value)} />
                  <PropertyNumber label="Mobile width (%)" value={scalar(selectedNode.props, "mobileWidth") || scalar(selectedNode.props, "width") || "100"} min={1} max={100} onChange={(value) => updateProp("mobileWidth", value)} />
                </>
              ) : null}
              {selectedNode.type === "image" || selectedNode.type === "spacer" || selectedNode.type === "shape" ? <PropertyNumber label="Minimum height (px)" value={scalar(selectedNode.props, "minHeight") || (selectedNode.type === "image" ? "220" : "40")} min={0} max={1200} onChange={(value) => updateProp("minHeight", value)} /> : null}
              {CONTAINERS.has(selectedNode.type) ? (
                <>
                  {selectedNode.type === "grid" ? <PropertyNumber label="Columns" value={scalar(selectedNode.props, "columns") || "2"} min={1} max={4} onChange={(value) => updateProp("columns", value)} /> : <PropertySelect label="Direction" value={scalar(selectedNode.props, "direction") || "column"} options={[{ value: "column", label: "Vertical stack" }, { value: "row", label: "Horizontal row" }]} onChange={(value) => updateProp("direction", value)} />}
                  <PropertyNumber label="Gap (px)" value={scalar(selectedNode.props, "gap") || "16"} min={0} max={80} onChange={(value) => updateProp("gap", value)} />
                </>
              ) : null}
              {selectedNode.type !== "divider" ? <PropertyNumber label="Padding (px)" value={scalar(selectedNode.props, "padding") || "0"} min={0} max={120} onChange={(value) => updateProp("padding", value)} /> : null}
              <PropertyNumber label="Corner radius (px)" value={scalar(selectedNode.props, "radius") || "0"} min={0} max={60} onChange={(value) => updateProp("radius", value)} />
              {["heading", "text", "button", "badge"].includes(selectedNode.type) ? (
                <>
                  <PropertyNumber label="Font size (px)" value={scalar(selectedNode.props, "fontSize") || (selectedNode.type === "heading" ? "40" : "16")} min={10} max={96} onChange={(value) => updateProp("fontSize", value)} />
                  <PropertySelect label="Text alignment" value={scalar(selectedNode.props, "textAlign") || "left"} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} onChange={(value) => updateProp("textAlign", value)} />
                </>
              ) : null}
              {["container", "grid", "card", "heading", "text", "button", "badge", "shape"].includes(selectedNode.type) ? <PropertyColor label="Background colour" value={scalar(selectedNode.props, "background")} onChange={(value) => updateProp("background", value)} /> : null}
              <PropertyColor label="Text colour" value={scalar(selectedNode.props, "color")} onChange={(value) => updateProp("color", value)} />
              {["container", "grid", "card", "shape"].includes(selectedNode.type) ? <PropertyColor label="Gradient end" value={scalar(selectedNode.props, "gradientTo")} onChange={(value) => updateProp("gradientTo", value)} /> : null}
              {selectedNode.type === "divider" ? (
                <>
                  <PropertyColor label="Line colour" value={scalar(selectedNode.props, "borderColor") || "#ded8d0"} onChange={(value) => updateProp("borderColor", value)} />
                  <PropertyNumber label="Line width (px)" value={scalar(selectedNode.props, "borderWidth") || "1"} min={0} max={8} onChange={(value) => updateProp("borderWidth", value)} />
                </>
              ) : null}
              {["container", "card"].includes(selectedNode.type) ? <PropertySelect label="Shadow" value={scalar(selectedNode.props, "shadow") || "none"} options={[{ value: "none", label: "None" }, { value: "soft", label: "Soft" }, { value: "strong", label: "Strong" }]} onChange={(value) => updateProp("shadow", value)} /> : null}
              <PropertyNumber label="Top margin (px)" value={scalar(selectedNode.props, "marginTop") || "0"} min={-80} max={200} onChange={(value) => updateProp("marginTop", value)} />
              <p className="st-buildlab-help">{CONTAINERS.has(selectedNode.type) ? "Select this container, then add another element to nest it inside. Use the layer controls to reorder siblings." : "Select a container or grid to add nested elements."}</p>
            </div>
          ) : (
            <p className="st-buildlab-help">Select a layer to edit its content, sizing, colours, typography, corners and effects.</p>
          )}
        </>
      )}
    </div>
  );
}
