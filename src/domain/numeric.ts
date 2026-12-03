import Decimal from "decimal.js";

/**
 * Decimal arithmetic used by every calculation. JavaScript floating-point numbers are never
 * used for money, token quantities or percentages inside the domain layer.
 */
export const D = Decimal.clone({
  precision: 60,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -40,
  toExpPos: 40,
});

export type Dec = Decimal;

export const ZERO = new D(0);
export const ONE = new D(1);
export const HUNDRED = new D(100);

/** Plain decimal notation only: digits with an optional fractional part. No sign, no exponent. */
const PLAIN_DECIMAL = /^(?:0|[1-9]\d{0,30})(?:\.\d{1,30})?$/;

export type ParseResult = { ok: true; value: Dec } | { ok: false; error: string };

export interface ParseOptions {
  /** Field name used in error messages. */
  field: string;
  min?: string;
  max?: string;
  /** Maximum digits after the decimal point. */
  maxDp?: number;
  /** Whether zero is acceptable. Defaults to true. */
  allowZero?: boolean;
}

/**
 * Strictly parse a user- or provider-supplied decimal string. Rejects NaN, Infinity, negative
 * values, exponent notation, thousands separators and excessive precision with a readable reason.
 */
export function parseDecimal(raw: unknown, opts: ParseOptions): ParseResult {
  const { field } = opts;
  if (typeof raw !== "string") {
    return { ok: false, error: `${field} must be a number written as text, for example "100.5".` };
  }
  const text = raw.trim();
  if (text.length === 0) {
    return { ok: false, error: `${field} is required.` };
  }
  if (text.length > 40) {
    return { ok: false, error: `${field} is too long.` };
  }
  if (!PLAIN_DECIMAL.test(text)) {
    if (/[,_\s]/.test(text)) {
      return { ok: false, error: `${field} must use digits and a dot only, without commas or spaces.` };
    }
    if (/^[-+]/.test(text)) {
      return { ok: false, error: `${field} must not be negative or signed.` };
    }
    if (/[eE]/.test(text) || /infinity|nan/i.test(text)) {
      return { ok: false, error: `${field} must be a plain decimal number.` };
    }
    return { ok: false, error: `${field} must be a plain decimal number such as "1250.75".` };
  }
  const value = new D(text);
  if (!value.isFinite()) {
    return { ok: false, error: `${field} must be a finite number.` };
  }
  const dp = value.decimalPlaces();
  if (opts.maxDp !== undefined && dp > opts.maxDp) {
    return { ok: false, error: `${field} can have at most ${opts.maxDp} decimal places.` };
  }
  if (opts.allowZero === false && value.isZero()) {
    return { ok: false, error: `${field} must be greater than zero.` };
  }
  if (opts.min !== undefined && value.lt(new D(opts.min))) {
    return { ok: false, error: `${field} must be at least ${opts.min}.` };
  }
  if (opts.max !== undefined && value.gt(new D(opts.max))) {
    return { ok: false, error: `${field} must be at most ${opts.max}.` };
  }
  return { ok: true, value };
}

/** Fixed-point decimal string with half-up rounding. Used for every serialised number. */
export function toFixedString(value: Dec, decimalPlaces: number): string {
  return value.toDecimalPlaces(decimalPlaces, D.ROUND_HALF_UP).toFixed(decimalPlaces);
}

/** Round down (toward zero) to a number of decimal places. */
export function floorToDecimals(value: Dec, decimalPlaces: number): Dec {
  return value.toDecimalPlaces(decimalPlaces, D.ROUND_DOWN);
}

/** Convert a raw base-unit integer string into human units for the given decimals. */
export function rawToHuman(raw: string, decimals: number): Dec {
  return new D(raw).div(new D(10).pow(decimals));
}

/** Convert human units to a raw base-unit integer string, rounding DOWN so the quote never exceeds the requested amount. */
export function humanToRawFloor(human: Dec, decimals: number): string {
  return floorToDecimals(human.mul(new D(10).pow(decimals)), 0).toFixed(0);
}

export function isPositiveFinite(value: Dec | null | undefined): value is Dec {
  return value !== null && value !== undefined && value.isFinite() && value.gt(0);
}
