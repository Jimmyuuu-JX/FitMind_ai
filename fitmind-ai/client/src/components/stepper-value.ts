/**
 * Value arithmetic for the `Stepper` (docs/UI_SPEC.md 3.6), kept out of the
 * component so it can be tested on its own.
 */

/** Non-negative decimal while typing ("", "60", "62.", "62.5"). */
export const DECIMAL_INPUT_PATTERN = /^\d{0,4}(\.\d{0,2})?$/;
/** Non-negative whole number while typing. */
export const INTEGER_INPUT_PATTERN = /^\d{0,3}$/;

/**
 * Steps a numeric text value. A blank value counts as 0 and the result never
 * goes below 0; decimals are rounded to two places so 2.5 steps stay exact.
 *
 * @param value - Current text value
 * @param delta - Step to add (negative to subtract)
 * @returns Next text value
 */
export function stepNumericValue(value: string, delta: number): string {
  const current = Number.parseFloat(value);
  const base = Number.isFinite(current) ? current : 0;
  const next = Math.max(0, Math.round((base + delta) * 100) / 100);

  return `${next}`;
}
