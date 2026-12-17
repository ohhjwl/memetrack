import type { Token } from "@/lib/market";
import { bondingEstimate, pulseColumns } from "@/lib/pulse";
import { money, pct } from "@/lib/utils";
import { RowButton } from "@/components/controls";
import { SafetyBadge } from "@/components/safety-badge";

export function PulseBoard({ tokens, onPick }: { tokens: Token[]; onPick: (token: Token) => void }) {
  const columns = pulseColumns(tokens);
  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-2 overflow-y-auto p-2.5 md:grid-cols-3 md:overflow-hidden">
      {columns.map((column) => (
        <div key={column.id} className="flex min-h-48 flex-col overflow-hidden rounded-xl border border-line/60 bg-raise/60 md:min-h-0">
          <div className="px-3 pt-3 pb-2">
            <p className="text-sm font-semibold tracking-tight">{column.title}</p>
            <p className="text-xs text-faint">{column.note}</p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {column.rows.length === 0 ? <p className="px-3 pb-3 text-xs text-faint">Nothing in this column yet.</p> : null}
            {column.rows.map((token) => {
              const bond = bondingEstimate(token);
              return (
                <div key={token.id} className="relative flex w-full items-center gap-2 border-t border-line/60 px-3 py-2 text-left hover:bg-chip">
                  <RowButton label={`${token.symbol}, ${money(token.marketCap)} market cap. Open chart`} onClick={() => onPick(token)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{token.symbol}</span>
                    <span className="block truncate text-xs text-faint">{money(token.marketCap)}</span>
                  </span>
                  <SafetyBadge token={token} className="relative z-10" />
                  {bond != null ? <span className="text-xs tabular-nums text-hot">{bond.toFixed(0)}%</span> : null}
                  <span className={token.change.h1 >= 0 ? "text-xs text-up" : "text-xs text-down"}>{pct(token.change.h1)}</span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
