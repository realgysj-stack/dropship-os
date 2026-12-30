import type { StoreLayout } from "../../lib/types";
import { SECTION_BY_TYPE } from "./section-catalogue";

/**
 * Detecting the starter page the API hands a shop that has never saved one.
 *
 * New shops used to open in the studio on a hero, a featured shelf, a catalogue and a footer —
 * a pre-made page nobody chose. The studio now opens those shops on a blank canvas instead. To
 * do that without a server change it has to recognise the untouched starter document exactly:
 * same four sections, same ids, same order, and every prop still at its catalogue default.
 *
 * The test is deliberately strict and fails safe. A shop that has changed even one character
 * never matches, and if the catalogue's defaults ever drift from the server's the match simply
 * stops happening — the starter page stays as it is, which is the old behaviour, never a
 * merchant's work being mistaken for an empty page.
 */

const STARTER_IDS = ["hero", "featured", "catalogue", "footer"] as const;

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isUntouchedStarter(layout: StoreLayout): boolean {
  if (layout.sections.length !== STARTER_IDS.length) return false;
  return layout.sections.every((section, index) => {
    const expected = STARTER_IDS[index];
    if (section.id !== expected || section.type !== expected) return false;
    const definition = SECTION_BY_TYPE[section.type];
    if (!definition) return false;
    if (!section.visible) return false;
    const keys = new Set([...Object.keys(definition.defaults), ...Object.keys(section.props)]);
    for (const key of keys) {
      if (!sameValue(definition.defaults[key], section.props[key])) return false;
    }
    return true;
  });
}
