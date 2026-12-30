import { useId, useMemo, useState } from "react";
import type { SectionDefinition } from "./section-catalogue";
import { SECTION_DEFS } from "./section-catalogue";
import type { LayoutEditor } from "./use-layout-editor";

/**
 * The studio's left rail: the element palette and the page outline.
 *
 * Everything here is a button, including reordering. Drag-and-drop would look modern and then
 * exclude anyone on a keyboard or a screen reader, and this is the only way to restructure a page,
 * so the outline has to work the same for every merchant.
 */

/** Palette groups, in the order they are shown. Types not listed here are simply not offered. */
const GROUPS: { title: string; types: string[] }[] = [
  { title: "Commerce", types: ["hero", "featured", "catalogue", "categories"] },
  { title: "Content", types: ["richText", "splitFeature", "imageBanner", "gallery", "stats", "faq"] },
  { title: "Social", types: ["testimonials", "logoStrip", "newsletter", "footer"] },
  { title: "Notice", types: ["announcement"] },
];

/** One lookup for the outline labels, built once from the same catalogue the palette reads. */
const LABELS = new Map<string, string>(SECTION_DEFS.map((definition) => [definition.type, definition.label]));

function matchesQuery(definition: SectionDefinition, needle: string): boolean {
  if (!needle) return true;
  return definition.label.toLowerCase().includes(needle) || definition.description.toLowerCase().includes(needle);
}

export function Palette({ editor }: { editor: LayoutEditor }) {
  const [tab, setTab] = useState<"elements" | "page">("elements");
  const [query, setQuery] = useState("");
  const baseId = useId();
  const elementsTabId = `${baseId}-elements-tab`;
  const pageTabId = `${baseId}-page-tab`;

  const needle = query.trim().toLowerCase();

  const visibleDefs = useMemo(
    () => SECTION_DEFS.filter((definition) => matchesQuery(definition, needle)),
    [needle],
  );

  const sections = editor.layout.sections;

  return (
    <div className="st-palette">
      <div className="st-tabs" role="tablist" aria-label="Studio panel">
        <button
          type="button"
          role="tab"
          id={elementsTabId}
          className="st-tab"
          aria-selected={tab === "elements"}
          aria-controls={`${baseId}-elements`}
          onClick={() => setTab("elements")}
        >
          Elements
        </button>
        <button
          type="button"
          role="tab"
          id={pageTabId}
          className="st-tab"
          aria-selected={tab === "page"}
          aria-controls={`${baseId}-page`}
          onClick={() => setTab("page")}
        >
          Page
        </button>
      </div>

      {tab === "elements" ? (
        <div id={`${baseId}-elements`} role="tabpanel" aria-labelledby={elementsTabId}>
          <input
            type="search"
            className="st-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search elements"
            aria-label="Search elements"
          />

          {visibleDefs.length === 0 ? (
            <p className="st-empty">No elements match that.</p>
          ) : (
            GROUPS.map((group) => {
              const defs = visibleDefs.filter((definition) => group.types.includes(definition.type));
              if (defs.length === 0) return null;
              return (
                <div className="st-group" key={group.title}>
                  <p className="st-group-title">{group.title}</p>
                  {defs.map((definition) => (
                    <button
                      key={definition.type}
                      type="button"
                      className="st-el"
                      title={definition.description}
                      onClick={() => editor.addSection(definition.type, editor.selectedId)}
                    >
                      <span className="st-el-glyph" aria-hidden="true">
                        {definition.glyph}
                      </span>
                      <span className="st-el-label">{definition.label}</span>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div id={`${baseId}-page`} role="tabpanel" aria-labelledby={pageTabId}>
          {sections.length === 0 ? (
            <p className="st-empty">Your page is empty. Add an element to begin.</p>
          ) : (
            <ol className="st-outline">
              {sections.map((section, index) => {
                const label = LABELS.get(section.type) ?? section.type;
                return (
                  <li
                    key={section.id}
                    className="st-outline-row"
                    data-current={section.id === editor.selectedId ? "true" : undefined}
                  >
                    <button
                      type="button"
                      className="st-outline-pick"
                      onClick={() => editor.select(section.id)}
                      aria-label={`Select ${label} section, position ${index + 1}`}
                    >
                      <span aria-hidden="true">{index + 1}</span> {label}
                    </button>
                    <div className="st-outline-actions">
                      <button
                        type="button"
                        aria-pressed={section.visible}
                        aria-label={`${section.visible ? "Hide" : "Show"} ${label} section`}
                        onClick={() => editor.setVisible(section.id, !section.visible)}
                      >
                        {section.visible ? "Hide" : "Show"}
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${label} up`}
                        disabled={index === 0}
                        onClick={() => editor.moveSection(section.id, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${label} down`}
                        disabled={index === sections.length - 1}
                        onClick={() => editor.moveSection(section.id, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicate ${label} section`}
                        onClick={() => editor.duplicateSection(section.id)}
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${label} section`}
                        onClick={() => editor.removeSection(section.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
