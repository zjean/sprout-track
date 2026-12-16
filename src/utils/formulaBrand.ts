/** Formula brand on bottle feeds (issue #300). */

/** The brand field applies to any bottle type that contains formula ("Formula", "Formula/Breast"). */
export const showsFormulaBrand = (bottleType: string | null | undefined): boolean =>
  /formula/i.test(bottleType ?? '');

/** Trimmed brand, or null when blank/not a string. */
export const normalizeFormulaBrand = (brand: unknown): string | null =>
  typeof brand === 'string' && brand.trim() ? brand.trim() : null;

/** Distinct brands for the suggestion list: trimmed, case-insensitively deduped (first spelling wins), sorted. */
export const uniqueFormulaBrands = (brands: unknown[]): string[] => {
  const seen = new Map<string, string>();
  for (const b of brands) {
    const n = normalizeFormulaBrand(b);
    if (n && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
};
