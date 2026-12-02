import { useCallback, useEffect, useRef, useState } from "react";
import { createServerFn, useServerFn } from "@tanstack/react-start";
import { cleanPlatformInput, type PlatformBoard, type PlatformId, type PlatformWindow } from "@/lib/platform-board-core";

export type { PlatformBoard, PlatformId, PlatformRow, PlatformWindow } from "@/lib/platform-board-core";

/** Top traders on pump.fun, Axiom or Fomo, from public data providers (cached on the server). */
export const getPlatformBoard = createServerFn({ method: "GET" })
  .validator((input: unknown) => cleanPlatformInput(input))
  .handler(async ({ data }): Promise<PlatformBoard> => {
    const { platformBoard } = await import("@/lib/platform-board.server");
    return platformBoard(data.platform, data.window);
  });

/** Loads one platform board while `platform` is set, and refreshes it every 3 minutes. */
export function usePlatformBoard(platform: PlatformId | null, window: PlatformWindow) {
  const load = useServerFn(getPlatformBoard);
  const [board, setBoard] = useState<PlatformBoard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const ask = useRef(0);

  const refresh = useCallback(() => {
    if (!platform) return;
    const ticket = ++ask.current;
    setLoading(true);
    void load({ data: { platform, window } })
      .then((next) => {
        if (ticket !== ask.current) return;
        setBoard(next);
        setError("");
      })
      .catch(() => {
        if (ticket === ask.current) setError("Couldn't load this board. Try again in a moment.");
      })
      .finally(() => {
        if (ticket === ask.current) setLoading(false);
      });
  }, [load, platform, window]);

  useEffect(() => {
    refresh();
    if (!platform) return;
    const id = globalThis.setInterval(refresh, 3 * 60_000);
    return () => globalThis.clearInterval(id);
  }, [refresh, platform]);

  const current = board && board.platform === platform && board.window === window ? board : null;
  return { board: current, loading, error, refresh };
}
