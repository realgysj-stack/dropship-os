import { SUPPLIERS_A } from "./suppliers-a";
import { SUPPLIERS_B } from "./suppliers-b";
import { PAYMENT_PROVIDERS } from "./payments";
import { COSTS, ASSUMPTIONS } from "./economics";
import { STEPS } from "./steps";

export const SUPPLIERS = [...SUPPLIERS_A, ...SUPPLIERS_B].sort((a, b) => a.name.localeCompare(b.name));
export { PAYMENT_PROVIDERS, COSTS, ASSUMPTIONS, STEPS };

/** True when the guide has been populated with researched content. */
export const GUIDE_READY =
  SUPPLIERS.length > 0 && PAYMENT_PROVIDERS.length > 0 && STEPS.length > 0 && COSTS.length > 0;
