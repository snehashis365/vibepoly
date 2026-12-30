/**
 * Currency formatting helpers for Indian Rupee (₹) using 1 USD = 10 INR scaling.
 */

export const CURRENCY_SYMBOL = '₹';
export const CURRENCY_SCALE = 10;

/** Formats an integer rupee amount with Indian digit grouping (e.g. ₹15,000). */
export function formatINR(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const formatted = abs.toLocaleString('en-IN');
  return `${rounded < 0 ? '-' : ''}${CURRENCY_SYMBOL}${formatted}`;
}

/** Formats signed delta amounts (e.g. +₹2,000 or -₹500). */
export function formatSignedINR(delta: number): string {
  const rounded = Math.round(delta);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${CURRENCY_SYMBOL}${Math.abs(rounded).toLocaleString('en-IN')}`;
}

/**
 * Compact format for tight board tiles & small badges.
 * Shows exact grouped values below 6 digits (e.g. ₹600, ₹2,200, ₹15,000, ₹99,500)
 * and only rounds to K notation once the amount reaches 6 digits (e.g. ₹100K, ₹125.5K).
 */
export function formatCompactINR(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const prefix = rounded < 0 ? '-' : '';
  if (abs >= 100000) {
    const val = abs / 1000;
    const str = Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
    return `${prefix}${CURRENCY_SYMBOL}${str}K`;
  }
  return `${prefix}${CURRENCY_SYMBOL}${abs.toLocaleString('en-IN')}`;
}
