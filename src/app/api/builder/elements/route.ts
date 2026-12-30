import { json, preflightResponse } from "@/lib/api";
import { LAYOUT_VERSION, MAX_SECTIONS, SECTION_SPECS, SECTION_TYPES } from "@/lib/store-layout";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * The element catalogue a page can be built from, addressed without a shop.
 *
 * Anything that builds a storefront for a merchant — the studio, an MCP client, an assistant
 * plugin — needs the same vocabulary the server validates against. Serving it from one place
 * means a builder never has to guess a section type or a prop name, and a type cannot exist in
 * a client without existing here first. Only presentational defaults are exposed: no shop data,
 * no owner, nothing that is not already public in every rendered storefront.
 */
export async function GET() {
  const elements = SECTION_TYPES.map((type) => {
    const spec = SECTION_SPECS[type];
    return {
      type,
      label: spec.label,
      /** Every prop with the value the server fills in when a section is created. */
      defaults: spec.defaults,
      /** Prop keys the builder may set, so a caller can tell required copy from optional. */
      props: Object.entries(spec.props).map(([key, prop]) => ({
        key,
        kind: prop.kind,
        required: "required" in prop ? prop.required === true : false,
      })),
    };
  });

  return json({
    layoutVersion: LAYOUT_VERSION,
    maxSections: MAX_SECTIONS,
    elements,
  });
}
