import { serializeSpreadsheetCell } from './spreadsheet-text';

interface AdmittedDecimal {
  coefficient: bigint;
  exponent: number;
}

const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);

function normalize(decimal: AdmittedDecimal): AdmittedDecimal {
  let { coefficient, exponent } = decimal;
  if (coefficient === 0n) return { coefficient: 0n, exponent: 0 };
  while (coefficient % 10n === 0n) { coefficient /= 10n; exponent++; }
  return { coefficient, exponent };
}

/** The boundary is Number's shortest decimal, not the original form text or
 * binary expansion. Finite Number inputs bound exponent alignment; no arbitrary
 * decimal strings, currency scale or server rounding policy are accepted. */
function admittedDecimal(value: number | undefined): AdmittedDecimal | undefined {
  if (!finite(value)) return undefined;
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(value));
  if (!match) return undefined;
  const fraction = match[3] ?? '';
  return normalize({
    coefficient: BigInt(match[2] + fraction) * (match[1] ? -1n : 1n),
    exponent: Number(match[4] ?? 0) - fraction.length,
  });
}

/** Every returned Number must retain the whole decimal result in its shortest
 * representation. Unsupported precision, overflow and nonzero underflow stay
 * unknown; a finite but rounded conversion is not admitted. */
function materialize(decimal: AdmittedDecimal): number | undefined {
  const normalized = normalize(decimal);
  const value = Number(`${normalized.coefficient}e${normalized.exponent}`);
  const roundtrip = admittedDecimal(value);
  if (!roundtrip) return undefined;
  return roundtrip.coefficient === normalized.coefficient && roundtrip.exponent === normalized.exponent ? value : undefined;
}

/** Accumulate all terms before the single public materialization. In particular,
 * an unsupported prefix or temporary overflow cannot discard later cancellation. */
export function sumObservedGlAmounts(values: readonly (number | undefined)[]): number | undefined {
  if (!values.length) return undefined;
  let coefficient = 0n;
  let exponent = 0;
  for (const value of values) {
    const decimal = admittedDecimal(value);
    if (!decimal) return undefined;
    const aligned = Math.min(exponent, decimal.exponent);
    coefficient = coefficient * 10n ** BigInt(exponent - aligned)
      + decimal.coefficient * 10n ** BigInt(decimal.exponent - aligned);
    exponent = aligned;
  }
  return materialize({ coefficient, exponent });
}

export function multiplyObservedGlAmounts(left: number | undefined, right: number | undefined): number | undefined {
  const first = admittedDecimal(left);
  const second = admittedDecimal(right);
  return first && second ? materialize({ coefficient: first.coefficient * second.coefficient, exponent: first.exponent + second.exponent }) : undefined;
}

function centPrecision(value: number): 2 | undefined {
  return Number(value.toFixed(2)) === value ? 2 : undefined;
}

/** Existing cent lexemes survive only when they preserve the admitted value. */
export function formatObservedGlAmount(value: number): string {
  return centPrecision(value) === 2 ? value.toFixed(2) : String(value);
}

/** Keep numbers typed through the existing formula-safe serializer. Applying
 * precision per cell preserves fractions without changing columns or text rules. */
export function serializeObservedGlRow(values: readonly (string | number)[], delimiter: ',' | '\t'): string {
  return values.map(value => serializeSpreadsheetCell(value, delimiter,
    typeof value === 'number' && Number.isFinite(value) ? centPrecision(value) : undefined)).join(delimiter);
}
