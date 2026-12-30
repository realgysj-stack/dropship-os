import { useCallback, useMemo, useRef, useState } from "react";
import type { LayoutListItem, LayoutPropValue, LayoutSection, LayoutTheme, StorefrontChrome, StorefrontChromeLink, StoreLayout } from "../../lib/types";
import { newSection } from "./section-catalogue";

/**
 * The editor's single source of truth: the layout on the canvas, what is selected, and a bounded
 * undo history. Every mutation goes through `commit`, which snapshots the previous document, so
 * undo and redo behave the same for a one-character edit and for deleting a section.
 *
 * Nothing here talks to the network. The page saves explicitly, which keeps a slow request from
 * fighting a fast edit and makes "Saved" mean the server has it.
 */

const HISTORY_LIMIT = 60;

export type LayoutEditor = {
  layout: StoreLayout;
  selectedId: string | null;
  selected: LayoutSection | null;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  select: (id: string | null) => void;
  addSection: (type: string, afterId?: string | null) => void;
  /** Drop a new section at an exact position in the page, as drag-and-drop does. */
  addSectionAt: (type: string, index: number) => void;
  removeSection: (id: string) => void;
  duplicateSection: (id: string) => void;
  moveSection: (id: string, delta: number) => void;
  /** Move a section to an exact position; `index` is where it should sit afterwards. */
  moveSectionTo: (id: string, index: number) => void;
  setVisible: (id: string, visible: boolean) => void;
  updateProp: (id: string, key: string, value: LayoutPropValue) => void;
  updateListItem: (id: string, key: string, index: number, field: string, value: string | number | boolean) => void;
  addListItem: (id: string, key: string) => void;
  removeListItem: (id: string, key: string, index: number) => void;
  updateTheme: (patch: Partial<LayoutTheme>) => void;
  updateChrome: (patch: Partial<StorefrontChrome>) => void;
  updateChromeLink: (group: "headerLinks" | "footerLinks", index: number, field: keyof StorefrontChromeLink, value: string) => void;
  addChromeLink: (group: "headerLinks" | "footerLinks") => void;
  removeChromeLink: (group: "headerLinks" | "footerLinks", index: number) => void;
  replaceLayout: (layout: StoreLayout, options?: { markSaved?: boolean }) => void;
  markSaved: (layout: StoreLayout) => void;
  undo: () => void;
  redo: () => void;
};

function clone(layout: StoreLayout): StoreLayout {
  return structuredClone(layout);
}

function uniqueId(type: string, taken: Set<string>): string {
  const base = type.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 12) || "section";
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 7);
    const id = `${base}-${suffix}`.slice(0, 32);
    if (!taken.has(id) && /^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) return id;
  }
  return `section-${Date.now().toString(36)}`.slice(0, 32);
}

export function useLayoutEditor(initial: StoreLayout): LayoutEditor {
  const [layout, setLayout] = useState<StoreLayout>(() => clone(initial));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const past = useRef<StoreLayout[]>([]);
  const future = useRef<StoreLayout[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);

  const commit = useCallback((updater: (current: StoreLayout) => StoreLayout) => {
    setLayout((current) => {
      const next = updater(current);
      if (next === current) return current;
      past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), clone(current)];
      future.current = [];
      setDirty(true);
      setHistoryVersion((version) => version + 1);
      return next;
    });
  }, []);

  const select = useCallback((id: string | null) => setSelectedId(id), []);

  const addSection = useCallback(
    (type: string, afterId?: string | null) => {
      let created = "";
      commit((current) => {
        const taken = new Set(current.sections.map((section) => section.id));
        created = uniqueId(type, taken);
        const section = newSection(type, created);
        const sections = [...current.sections];
        const at = afterId ? sections.findIndex((entry) => entry.id === afterId) : -1;
        if (at >= 0) sections.splice(at + 1, 0, section as LayoutSection);
        else sections.push(section as LayoutSection);
        return { ...current, sections };
      });
      // Selection follows the new section so the inspector opens on it.
      if (created) window.setTimeout(() => setSelectedId(created), 0);
    },
    [commit],
  );

  const addSectionAt = useCallback(
    (type: string, index: number) => {
      let created = "";
      commit((current) => {
        const taken = new Set(current.sections.map((section) => section.id));
        created = uniqueId(type, taken);
        const section = newSection(type, created);
        const sections = [...current.sections];
        const at = Math.max(0, Math.min(index, sections.length));
        sections.splice(at, 0, section as LayoutSection);
        return { ...current, sections };
      });
      if (created) window.setTimeout(() => setSelectedId(created), 0);
    },
    [commit],
  );

  const removeSection = useCallback(
    (id: string) => {
      commit((current) => ({ ...current, sections: current.sections.filter((section) => section.id !== id) }));
      setSelectedId((current) => (current === id ? null : current));
    },
    [commit],
  );

  const duplicateSection = useCallback(
    (id: string) => {
      let created = "";
      commit((current) => {
        const index = current.sections.findIndex((section) => section.id === id);
        if (index < 0) return current;
        const source = current.sections[index];
        created = uniqueId(source.type, new Set(current.sections.map((section) => section.id)));
        const copy: LayoutSection = {
          id: created,
          type: source.type,
          visible: source.visible,
          props: structuredClone(source.props),
        };
        const sections = [...current.sections];
        sections.splice(index + 1, 0, copy);
        return { ...current, sections };
      });
      if (created) window.setTimeout(() => setSelectedId(created), 0);
    },
    [commit],
  );

  const moveSection = useCallback(
    (id: string, delta: number) => {
      commit((current) => {
        const index = current.sections.findIndex((section) => section.id === id);
        const target = index + delta;
        if (index < 0 || target < 0 || target >= current.sections.length) return current;
        const sections = [...current.sections];
        const [moved] = sections.splice(index, 1);
        sections.splice(target, 0, moved);
        return { ...current, sections };
      });
    },
    [commit],
  );

  const moveSectionTo = useCallback(
    (id: string, index: number) => {
      commit((current) => {
        const from = current.sections.findIndex((section) => section.id === id);
        if (from < 0) return current;
        const sections = [...current.sections];
        const [moved] = sections.splice(from, 1);
        const to = Math.max(0, Math.min(index, sections.length));
        if (to === from) return current;
        sections.splice(to, 0, moved);
        return { ...current, sections };
      });
    },
    [commit],
  );

  const setVisible = useCallback(
    (id: string, visible: boolean) => {
      commit((current) => ({
        ...current,
        sections: current.sections.map((section) => (section.id === id ? { ...section, visible } : section)),
      }));
    },
    [commit],
  );

  const updateProp = useCallback(
    (id: string, key: string, value: LayoutPropValue) => {
      commit((current) => ({
        ...current,
        sections: current.sections.map((section) =>
          section.id === id ? { ...section, props: { ...section.props, [key]: value } } : section,
        ),
      }));
    },
    [commit],
  );

  const updateListItem = useCallback(
    (id: string, key: string, index: number, field: string, value: string | number | boolean) => {
      commit((current) => ({
        ...current,
        sections: current.sections.map((section) => {
          if (section.id !== id) return section;
          const existing = Array.isArray(section.props[key]) ? (section.props[key] as LayoutListItem[]) : [];
          const items = existing.map((item, position) => (position === index ? { ...item, [field]: value } : item));
          return { ...section, props: { ...section.props, [key]: items } };
        }),
      }));
    },
    [commit],
  );

  const addListItem = useCallback(
    (id: string, key: string) => {
      commit((current) => ({
        ...current,
        sections: current.sections.map((section) => {
          if (section.id !== id) return section;
          const existing = Array.isArray(section.props[key]) ? [...(section.props[key] as LayoutListItem[])] : [];
          existing.push({});
          return { ...section, props: { ...section.props, [key]: existing } };
        }),
      }));
    },
    [commit],
  );

  const removeListItem = useCallback(
    (id: string, key: string, index: number) => {
      commit((current) => ({
        ...current,
        sections: current.sections.map((section) => {
          if (section.id !== id) return section;
          const existing = Array.isArray(section.props[key]) ? [...(section.props[key] as LayoutListItem[])] : [];
          existing.splice(index, 1);
          return { ...section, props: { ...section.props, [key]: existing } };
        }),
      }));
    },
    [commit],
  );

  const updateTheme = useCallback(
    (patch: Partial<LayoutTheme>) => {
      commit((current) => ({ ...current, theme: { ...current.theme, ...patch } }));
    },
    [commit],
  );

  const updateChrome = useCallback(
    (patch: Partial<StorefrontChrome>) => {
      commit((current) => ({ ...current, chrome: { ...current.chrome, ...patch } }));
    },
    [commit],
  );

  const updateChromeLink = useCallback(
    (group: "headerLinks" | "footerLinks", index: number, field: keyof StorefrontChromeLink, value: string) => {
      commit((current) => {
        const links = current.chrome[group].map((link, position) =>
          position === index ? { ...link, [field]: value } : link,
        );
        return { ...current, chrome: { ...current.chrome, [group]: links } };
      });
    },
    [commit],
  );

  const addChromeLink = useCallback(
    (group: "headerLinks" | "footerLinks") => {
      commit((current) => {
        if (current.chrome[group].length >= 6) return current;
        const links = [...current.chrome[group], { label: "New link", href: "#top" }];
        return { ...current, chrome: { ...current.chrome, [group]: links } };
      });
    },
    [commit],
  );

  const removeChromeLink = useCallback(
    (group: "headerLinks" | "footerLinks", index: number) => {
      commit((current) => {
        const links = current.chrome[group].filter((_, position) => position !== index);
        return { ...current, chrome: { ...current.chrome, [group]: links } };
      });
    },
    [commit],
  );

  const replaceLayout = useCallback(
    (next: StoreLayout, options?: { markSaved?: boolean }) => {
      commit(() => clone(next));
      if (options?.markSaved) {
        past.current = [];
        future.current = [];
        setDirty(false);
        setHistoryVersion((version) => version + 1);
      }
      setSelectedId((current) => (next.sections.some((section) => section.id === current) ? current : null));
    },
    [commit],
  );

  const markSaved = useCallback((saved: StoreLayout) => {
    setLayout(clone(saved));
    setDirty(false);
    past.current = [];
    future.current = [];
    setHistoryVersion((version) => version + 1);
  }, []);

  const undo = useCallback(() => {
    const previous = past.current.pop();
    if (!previous) return;
    setLayout((current) => {
      future.current = [clone(current), ...future.current].slice(0, HISTORY_LIMIT);
      return previous;
    });
    setDirty(true);
    setHistoryVersion((version) => version + 1);
  }, []);

  const redo = useCallback(() => {
    const [next, ...rest] = future.current;
    if (!next) return;
    future.current = rest;
    setLayout((current) => {
      past.current = [...past.current.slice(-(HISTORY_LIMIT - 1)), clone(current)];
      return next;
    });
    setDirty(true);
    setHistoryVersion((version) => version + 1);
  }, []);

  const selected = useMemo(
    () => layout.sections.find((section) => section.id === selectedId) ?? null,
    [layout.sections, selectedId],
  );

  // `historyVersion` is read so the memo recomputes when the refs change.
  const canUndo = historyVersion >= 0 && past.current.length > 0;
  const canRedo = historyVersion >= 0 && future.current.length > 0;

  return {
    layout,
    selectedId,
    selected,
    dirty,
    canUndo,
    canRedo,
    select,
    addSection,
    addSectionAt,
    removeSection,
    duplicateSection,
    moveSection,
    moveSectionTo,
    setVisible,
    updateProp,
    updateListItem,
    addListItem,
    removeListItem,
    updateTheme,
    updateChrome,
    updateChromeLink,
    addChromeLink,
    removeChromeLink,
    replaceLayout,
    markSaved,
    undo,
    redo,
  };
}
