/**
 * Currency formatting helpers for Indian Rupee (₹) using 1 USD = 100 INR scaling.
 */

export const CURRENCY_SYMBOL = '₹';
export const CURRENCY_SCALE = 100;

/** Formats an integer rupee amount with Indian digit grouping (e.g. ₹1,50,000). */
export function formatINR(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const formatted = abs.toLocaleString('en-IN');
  return `${rounded < 0 ? '-' : ''}${CURRENCY_SYMBOL}${formatted}`;
}

/** Formats signed delta amounts (e.g. +₹20,000 or -₹5,000). */
export function formatSignedINR(delta: number): string {
  const rounded = Math.round(delta);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${CURRENCY_SYMBOL}${Math.abs(rounded).toLocaleString('en-IN')}`;
}

/** Compact format for tight 3D board tiles & small badges (e.g. ₹6K, ₹1.5L, ₹20K). */
export function formatCompactINR(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const prefix = rounded < 0 ? '-' : '';
  if (abs >= 100000) {
    const val = abs / 100000;
    const str = Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
    return `${prefix}${CURRENCY_SYMBOL}${str}L`;
  }
  if (abs >= 1000) {
    const val = abs / 1000;
    const str = Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
    return `${prefix}${CURRENCY_SYMBOL}${str}K`;
  }
  return `${prefix}${CURRENCY_SYMBOL}${abs}`;
}
