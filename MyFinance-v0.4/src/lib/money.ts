// Money helpers. Amounts are always integers in paise (₹1 = 100 paise).
// Text is parsed digit-by-digit — never through floating point.

const MAX_PAISE = 100_000_000_000; // ₹100 crore, matches the database limit

/**
 * Turn what the user typed ("1,250.5", "₹ 500", "૫૦૦") into paise.
 * Returns null when the text is not a valid positive amount.
 */
export function parseRupeesToPaise(input: string): number | null {
  if (!input) return null;
  const cleaned = toAsciiDigits(input).replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  const m = /^(\d{1,12})(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!m) return null;
  const rupees = Number(m[1]);
  const fraction = (m[2] ?? '').padEnd(2, '0');
  const paise = rupees * 100 + Number(fraction);
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > MAX_PAISE) return null;
  return paise;
}

/** Gujarati (૦-૯) and Devanagari (०-९) digits → ASCII digits. */
export function toAsciiDigits(s: string): string {
  return s
    .replace(/[૦-૯]/g, (d) => String(d.charCodeAt(0) - 0x0ae6))
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

/** Indian digit grouping: 1234567 → "12,34,567" */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

export interface FormatOptions {
  /** show paise even when they are zero (default: only when non-zero) */
  alwaysShowPaise?: boolean;
  /** prefix + for positive values */
  showPlus?: boolean;
  /** hide the ₹ symbol */
  noSymbol?: boolean;
}

/** 123456789 paise → "₹12,34,567.89" */
export function formatPaise(paise: number, opts: FormatOptions = {}): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100).toString();
  const p = abs % 100;
  let out = groupIndian(rupees);
  if (p !== 0 || opts.alwaysShowPaise) out += '.' + p.toString().padStart(2, '0');
  const sign = negative ? '−' : opts.showPlus && abs > 0 ? '+' : '';
  return sign + (opts.noSymbol ? '' : '₹') + out;
}

/** Compact form for charts: ₹1.2L, ₹3.4Cr, ₹12K */
export function formatPaiseCompact(paise: number): string {
  const rupees = Math.abs(paise) / 100;
  const sign = paise < 0 ? '−' : '';
  if (rupees >= 1e7) return `${sign}₹${trim(rupees / 1e7)}Cr`;
  if (rupees >= 1e5) return `${sign}₹${trim(rupees / 1e5)}L`;
  if (rupees >= 1e3) return `${sign}₹${trim(rupees / 1e3)}K`;
  return `${sign}₹${Math.round(rupees)}`;
}

function trim(n: number): string {
  return n >= 100 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, '');
}

/** Paise value for an editable amount field ("1250.50"). */
export function paiseToInput(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  return p === 0 ? String(rupees) : `${rupees}.${String(p).padStart(2, '0')}`;
}
