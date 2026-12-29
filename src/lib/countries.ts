/** Shipping destinations the checkout accepts. Shared by the form and the server action. */
export const COUNTRIES: readonly (readonly [string, string])[] = [
  ["US", "United States"],
  ["GB", "United Kingdom"],
  ["CA", "Canada"],
  ["AU", "Australia"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["IT", "Italy"],
  ["ES", "Spain"],
  ["NL", "Netherlands"],
  ["IE", "Ireland"],
  ["JP", "Japan"],
  ["IN", "India"],
];

export const COUNTRY_CODES: readonly string[] = COUNTRIES.map(([code]) => code);

export function isSupportedCountry(code: string): boolean {
  return COUNTRY_CODES.includes(code);
}
