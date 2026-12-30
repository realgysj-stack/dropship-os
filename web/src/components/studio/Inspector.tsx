import { useId } from "react";
import type { FieldSpec } from "./section-catalogue";
import { SECTION_BY_TYPE } from "./section-catalogue";
import type { LayoutEditor } from "./use-layout-editor";
import type { LayoutPropValue, LayoutSection, LayoutTheme } from "../../lib/types";

/**
 * The right-hand inspector for the storefront studio. It is a pure view over `LayoutEditor`: every
 * control writes back through the editor's actions, so undo, dirty state and saving stay in one
 * place. Fields are described by the section catalogue, which means a new section type needs no
 * change here.
 */

type Write = (key: string, value: string | number | boolean) => void;
type WriteItem = (key: string, index: number, field: string, value: string | number | boolean) => void;

function readString(value: LayoutPropValue | undefined): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function readBool(value: LayoutPropValue | undefined): boolean {
  return value === true;
}

function readInt(value: LayoutPropValue | undefined, min: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : min;
}

function readItems(value: LayoutPropValue | undefined): Record<string, string | number | boolean>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, string | number | boolean> => typeof item === "object" && item !== null,
  );
}

type FieldControlProps = {
  spec: FieldSpec;
  value: LayoutPropValue | undefined;
  write: Write;
  writeItem?: WriteItem;
  addItem?: (key: string) => void;
  removeItem?: (key: string, index: number) => void;
};

function FieldControl({ spec, value, write, writeItem, addItem, removeItem }: FieldControlProps) {
  const baseId = useId();
  const controlId = `${baseId}-${spec.key}`;
  const labelId = `${baseId}-${spec.key}-label`;
  const helpId = `${baseId}-${spec.key}-help`;
  const describedBy = spec.help ? helpId : undefined;
  const help = spec.help ? (
    <p className="st-help" id={helpId}>
      {spec.help}
    </p>
  ) : null;

  if (spec.kind === "text") {
    const text = readString(value);
    return (
      <div className="st-field">
        <label htmlFor={controlId}>{spec.label}</label>
        <input
          id={controlId}
          className="st-input"
          type="text"
          maxLength={spec.max}
          placeholder={spec.placeholder}
          value={text}
          aria-describedby={describedBy}
          onChange={(event) => write(spec.key, event.target.value)}
        />
        <span className="st-count">
          {text.length}/{spec.max}
        </span>
        {help}
      </div>
    );
  }

  if (spec.kind === "paragraph") {
    const text = readString(value);
    return (
      <div className="st-field">
        <label htmlFor={controlId}>{spec.label}</label>
        <textarea
          id={controlId}
          className="st-input st-textarea"
          rows={4}
          maxLength={spec.max}
          placeholder={spec.placeholder}
          value={text}
          aria-describedby={describedBy}
          onChange={(event) => write(spec.key, event.target.value)}
        />
        <span className="st-count">
          {text.length}/{spec.max}
        </span>
        {help}
      </div>
    );
  }

  if (spec.kind === "url") {
    return (
      <div className="st-field">
        <label htmlFor={controlId}>{spec.label}</label>
        <input
          id={controlId}
          className="st-input"
          type="url"
          placeholder={spec.placeholder}
          value={readString(value)}
          aria-describedby={describedBy}
          onChange={(event) => write(spec.key, event.target.value)}
        />
        {help}
      </div>
    );
  }

  if (spec.kind === "bool") {
    return (
      <div className="st-field">
        <label htmlFor={controlId}>{spec.label}</label>
        <input
          id={controlId}
          className="st-switch"
          type="checkbox"
          checked={readBool(value)}
          aria-describedby={describedBy}
          onChange={(event) => write(spec.key, event.target.checked)}
        />
        {help}
      </div>
    );
  }

  if (spec.kind === "int") {
    return (
      <div className="st-field">
        <label htmlFor={controlId}>{spec.label}</label>
        <input
          id={controlId}
          className="st-input"
          type="number"
          min={spec.min}
          max={spec.max}
          step={spec.step ?? 1}
          value={String(readInt(value, spec.min))}
          aria-describedby={describedBy}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) write(spec.key, next);
          }}
        />
        {help}
      </div>
    );
  }

  if (spec.kind === "enum") {
    return (
      <div className="st-field">
        <label htmlFor={controlId}>{spec.label}</label>
        <select
          id={controlId}
          className="st-input"
          value={readString(value)}
          aria-describedby={describedBy}
          onChange={(event) => write(spec.key, event.target.value)}
        >
          {spec.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {help}
      </div>
    );
  }

  const items = readItems(value);
  const full = items.length >= spec.max;

  return (
    <div className="st-field">
      <span className="st-label" id={labelId}>
        {spec.label}
      </span>
      {help}
      <div role="group" aria-labelledby={labelId}>
        {items.map((item, index) => {
          const title = readString(item[spec.titleKey]);
          return (
            <fieldset className="st-list-item" key={`${spec.key}-${index}`}>
              <legend>{title || index + 1}</legend>
              {spec.fields.map((field) => (
                <FieldControl
                  key={field.key}
                  spec={field}
                  value={item[field.key]}
                  write={(fieldKey, fieldValue) => {
                    if (writeItem) writeItem(spec.key, index, fieldKey, fieldValue);
                  }}
                />
              ))}
              <button
                type="button"
                aria-label="Remove item"
                disabled={!removeItem}
                onClick={() => {
                  if (removeItem) removeItem(spec.key, index);
                }}
              >
                Remove
              </button>
            </fieldset>
          );
        })}
      </div>
      <button
        type="button"
        disabled={!addItem || full}
        onClick={() => {
          if (addItem) addItem(spec.key);
        }}
      >
        Add item
      </button>
    </div>
  );
}

function SectionGroup({ editor, section }: { editor: LayoutEditor; section: LayoutSection }) {
  const baseId = useId();
  const visibilityId = `${baseId}-visible`;
  const index = editor.layout.sections.findIndex((entry) => entry.id === section.id);
  const atStart = index <= 0;
  const atEnd = index < 0 || index >= editor.layout.sections.length - 1;

  return (
    <details className="st-group" open>
      <summary>Section</summary>
      <div className="st-field">
        <label htmlFor={visibilityId}>Visible on the page</label>
        <input
          id={visibilityId}
          className="st-switch"
          type="checkbox"
          checked={section.visible}
          onChange={(event) => editor.setVisible(section.id, event.target.checked)}
        />
      </div>
      <button type="button" disabled={atStart} onClick={() => editor.moveSection(section.id, -1)}>
        Move up
      </button>
      <button type="button" disabled={atEnd} onClick={() => editor.moveSection(section.id, 1)}>
        Move down
      </button>
      <button type="button" onClick={() => editor.duplicateSection(section.id)}>
        Duplicate section
      </button>
    </details>
  );
}

function ThemeGroup({ editor }: { editor: LayoutEditor }) {
  const baseId = useId();
  const theme = editor.layout.theme;
  const accentId = `${baseId}-accent`;
  const accentHelpId = `${baseId}-accent-help`;
  const modeId = `${baseId}-mode`;
  const fontId = `${baseId}-font`;
  const radiusId = `${baseId}-radius`;
  const densityId = `${baseId}-density`;

  return (
    <details className="st-group" open>
      <summary>Page theme</summary>
      <div className="st-field">
        <label htmlFor={accentId}>Accent colour</label>
        <input
          id={accentId}
          className="st-input"
          type="text"
          placeholder="#e11d2a"
          value={theme.accent}
          aria-describedby={accentHelpId}
          onChange={(event) => editor.updateTheme({ accent: event.target.value })}
        />
        <p className="st-help" id={accentHelpId}>
          Leave blank to use the shop colour.
        </p>
      </div>
      <div className="st-field">
        <label htmlFor={modeId}>Mode</label>
        <select
          id={modeId}
          className="st-input"
          value={theme.mode}
          onChange={(event) => editor.updateTheme({ mode: event.target.value as LayoutTheme["mode"] })}
        >
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </div>
      <div className="st-field">
        <label htmlFor={fontId}>Typeface</label>
        <select
          id={fontId}
          className="st-input"
          value={theme.font}
          onChange={(event) => editor.updateTheme({ font: event.target.value as LayoutTheme["font"] })}
        >
          <option value="sans">Sans</option>
          <option value="serif">Serif</option>
          <option value="mono">Mono</option>
        </select>
      </div>
      <div className="st-field">
        <label htmlFor={radiusId}>Corners</label>
        <select
          id={radiusId}
          className="st-input"
          value={theme.radius}
          onChange={(event) => editor.updateTheme({ radius: event.target.value as LayoutTheme["radius"] })}
        >
          <option value="sharp">Sharp</option>
          <option value="soft">Soft</option>
          <option value="round">Round</option>
        </select>
      </div>
      <div className="st-field">
        <label htmlFor={densityId}>Density</label>
        <select
          id={densityId}
          className="st-input"
          value={theme.density}
          onChange={(event) => editor.updateTheme({ density: event.target.value as LayoutTheme["density"] })}
        >
          <option value="compact">Compact</option>
          <option value="comfortable">Comfortable</option>
        </select>
      </div>
    </details>
  );
}

export function Inspector({ editor }: { editor: LayoutEditor }) {
  const section = editor.selected;

  if (!section) {
    return (
      <div className="st-inspector">
        <p className="st-inspector-empty">
          Select a section on the page to edit it, or add one from the elements panel.
        </p>
        <ThemeGroup editor={editor} />
      </div>
    );
  }

  const definition = SECTION_BY_TYPE[section.type];
  const label = definition?.label ?? section.type;
  const fields: FieldSpec[] = definition?.fields ?? [];

  return (
    <div className="st-inspector">
      <header className="st-insp-head">
        <h2>{label}</h2>
        <code className="st-insp-id">{section.id}</code>
        <button type="button" aria-label="Delete section" onClick={() => editor.removeSection(section.id)}>
          Delete section
        </button>
      </header>

      {fields.map((spec) => (
        <FieldControl
          key={spec.key}
          spec={spec}
          value={section.props[spec.key]}
          write={(key, value) => editor.updateProp(section.id, key, value)}
          writeItem={(key, index, field, value) => editor.updateListItem(section.id, key, index, field, value)}
          addItem={(key) => editor.addListItem(section.id, key)}
          removeItem={(key, index) => editor.removeListItem(section.id, key, index)}
        />
      ))}

      <SectionGroup editor={editor} section={section} />
      <ThemeGroup editor={editor} />
    </div>
  );
}
