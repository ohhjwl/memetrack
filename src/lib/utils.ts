export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function money(n: number) {
  // A missing or broken number reads as a dash, never "$NaN" or "$InfinityB".
  if (!Number.isFinite(n)) return "—";
  const v = Math.abs(n);
  const r = (x: number, digits: number) => Number(x.toFixed(digits));
  // Round first, then pick the unit, so 999,999.5 reads "$1.00M" and not "$1000.0K".
  let text: string;
  if (v >= 1e9 || (v >= 1e6 && r(v / 1e6, 2) >= 1000)) text = `$${(v / 1e9).toFixed(2)}B`;
  else if (v >= 1e6 || (v >= 1e3 && r(v / 1e3, 1) >= 1000)) text = `$${(v / 1e6).toFixed(2)}M`;
  else if (v >= 1e3 || (v >= 1 && r(v, 0) >= 1000)) text = `$${(v / 1e3).toFixed(1)}K`;
  else if (v >= 1) text = `$${v.toFixed(0)}`;
  else text = `$${v.toFixed(2)}`;
  // Tiny negatives that round to zero are just $0.00, not -$0.00.
  return n < 0 && text !== "$0.00" ? `-${text}` : text;
}

export function pnl(n: number) {
  if (!Number.isFinite(n)) return "—";
  const text = Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = n < 0 && text !== "0.00" ? "-" : "+";
  return `${sign}$${text}`;
}

export function price(n: number) {
  if (!Number.isFinite(n) || n === 0) return "$0";
  if (n >= 1000) return `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toPrecision(3)}`;
}

export function pct(n: number) {
  if (!Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

export function shortAddr(addr: string) {
  if (addr.length < 10) return addr;
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}
