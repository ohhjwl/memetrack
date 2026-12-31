import { readLogMessage, swapRow, tradesFromLogs, isPumpVenue, watchedAddress, type LiveCoin } from "@/lib/live-trades-core";
import type { TapeRow } from "@/lib/pro-tape-core";
import { rpc } from "@/lib/solana-rpc";
import type { ParsedTx } from "@/lib/wallet-tracker-core";

/** The same free public server the browser already uses for Solana. No key. */
const SOCKET = "wss://solana-rpc.publicnode.com";
/** New trades go on screen together this often, so a busy coin doesn't redraw for every one. */
const FLUSH_MS = 250;
/** Pools that need a second read per trade: one at a time, and only the newest few wait. */
const READ_GAP_MS = 400;
const MAX_WAITING = 4;

/** Listens to one coin's trades until the returned function is called. Closed while the tab is hidden. */
export function watchTrades(input: { dex: string; coin: () => LiveCoin; onRows: (rows: TapeRow[]) => void; onLive: (live: boolean) => void }): () => void {
  let ws: WebSocket | null = null;
  let stop = false;
  let tries = 0;
  let retry = 0;
  let flush = 0;
  let batch: TapeRow[] = [];
  let waiting: string[] = [];
  let reading = false;

  const add = (rows: TapeRow[]) => {
    if (stop || !rows.length) return;
    batch.push(...rows);
    flush ||= window.setTimeout(() => {
      flush = 0;
      const rows = batch;
      batch = [];
      input.onRows(rows);
    }, FLUSH_MS);
  };
  const readNext = async () => {
    if (reading) return;
    reading = true;
    while (!stop && waiting.length) {
      const signature = waiting.pop()!;
      const body = await rpc<{ result: ParsedTx | null }>("getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]).catch(() => null);
      const row = swapRow(body?.result, signature, input.coin());
      if (row) add([row]);
      await new Promise((done) => setTimeout(done, READ_GAP_MS));
    }
    reading = false;
  };
  const onMessage = (text: string) => {
    const message = readLogMessage(text);
    if (!message) {
      // The answer to the subscription itself.
      if (/"id":1\b/.test(text) && /"result":\d/.test(text)) {
        tries = 0;
        input.onLive(true);
      }
      return;
    }
    const { rows, unsure } = tradesFromLogs(message.logs, message.signature, input.coin());
    add(rows);
    if (!rows.length && (unsure || !isPumpVenue(input.dex))) {
      waiting = [...waiting, message.signature].slice(-MAX_WAITING);
      void readNext();
    }
  };
  const open = () => {
    window.clearTimeout(retry);
    if (stop || ws || document.visibilityState === "hidden") return;
    const { address, pair } = input.coin();
    let socket: WebSocket;
    try {
      socket = new WebSocket(SOCKET);
    } catch {
      return;
    }
    ws = socket;
    socket.onopen = () => socket.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "logsSubscribe", params: [{ mentions: [watchedAddress({ dex: input.dex, address, pair })] }, { commitment: "confirmed" }] }));
    socket.onmessage = (event) => ws === socket && onMessage(String(event.data));
    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      if (stop) return;
      input.onLive(false);
      tries += 1;
      retry = window.setTimeout(open, Math.min(60_000, 1_000 * 2 ** tries));
    };
  };
  const close = () => {
    const socket = ws;
    ws = null;
    socket?.close();
  };
  const onVisible = () => {
    if (document.visibilityState === "hidden") {
      close();
      if (!stop) input.onLive(false);
    } else open();
  };
  document.addEventListener("visibilitychange", onVisible);
  open();
  return () => {
    stop = true;
    document.removeEventListener("visibilitychange", onVisible);
    window.clearTimeout(retry);
    window.clearTimeout(flush);
    close();
  };
}
