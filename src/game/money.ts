const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export function formatMoney(value: number) {
  const absolute = Math.abs(value);
  if (absolute >= 1_000_000) return `€${(value / 1_000_000).toFixed(absolute % 1_000_000 === 0 ? 0 : 1)}m`;
  if (absolute >= 1_000) return `€${Math.round(value / 1_000)}k`;
  return eur.format(value);
}
export function formatExactEur(value: number) { return eur.format(value); }
