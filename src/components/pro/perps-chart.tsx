import type { ProPrefs } from "@/lib/desk-mode-core";
import type { PerpBook, PerpFill, PerpMarket } from "@/lib/perps-core";
export function PerpsChart(props: { market: PerpMarket; book: PerpBook | null; fills: PerpFill[]; prefs: ProPrefs; onPrefs: (patch: Partial<ProPrefs>) => void }) {
  return <p className="m-auto">{props.market.coin} chart</p>;
}
