import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  addSavedWallet,
  importSavedWallets,
  listSavedWallets,
  removeSavedWallet,
  renameSavedWallet,
} from "@/lib/saved-wallets";
import {
  checkAddress,
  cleanLabel,
  cleanWalletList,
  defaultLabel,
  MAX_WALLETS,
  type SavedWallet,
  type WalletSource,
} from "@/lib/saved-wallets-core";

const LIST_KEY = "mt-saved-wallets";
/** Account id whose list this device last loaded. A different (or no) id means: merge once. */
const OWNER_KEY = "mt-saved-wallets-owner";
/** Wallets removed on purpose, so a trusted browser wallet does not add itself back on load. */
const FORGOT_KEY = "mt-wallets-forgotten";

export type WalletSync = "device" | "loading" | "account" | "error";
export type AddResult = { ok: true; address: string } | { ok: false; reason: string; secret?: boolean };

function readLocal(): SavedWallet[] {
  if (typeof window === "undefined") return [];
  try {
    return cleanWalletList(JSON.parse(localStorage.getItem(LIST_KEY) || "[]"));
  } catch {
    return [];
  }
}

function readForgotten(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(FORGOT_KEY) || "[]") as unknown;
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string").slice(-50) : [];
  } catch {
    return [];
  }
}

function writeForgotten(list: string[]) {
  try {
    localStorage.setItem(FORGOT_KEY, JSON.stringify(list.slice(-50)));
  } catch {
    /* private mode */
  }
}

/**
 * The wallets in the header's Wallets dialog. Signed in, the account on the server is the
 * source of truth and this device keeps a copy for a fast first paint. Signed out, they
 * live on this device only. Only public addresses and names are ever stored.
 */
export function useSavedWallets(userId: string | null) {
  const [wallets, setWallets] = useState<SavedWallet[]>([]);
  const [ready, setReady] = useState(false);
  const [sync, setSync] = useState<WalletSync>("device");
  const listRef = useRef<SavedWallet[]>([]);
  listRef.current = wallets;

  const list = useServerFn(listSavedWallets);
  const importAll = useServerFn(importSavedWallets);
  const add = useServerFn(addSavedWallet);
  const rename = useServerFn(renameSavedWallet);
  const remove = useServerFn(removeSavedWallet);

  useEffect(() => {
    setWallets(readLocal());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(LIST_KEY, JSON.stringify(wallets));
    } catch {
      /* private mode */
    }
  }, [wallets, ready]);

  const load = useCallback(async (merge = false) => {
    if (!userId) return;
    setSync("loading");
    try {
      const owner = localStorage.getItem(OWNER_KEY);
      // A failed save is retried by merging this device's list back in, so adds are not lost.
      const result = owner === userId && !merge ? await list() : await importAll({ data: readLocal() });
      localStorage.setItem(OWNER_KEY, userId);
      setWallets(result.wallets);
      setSync("account");
    } catch {
      setSync("error");
    }
  }, [userId, list, importAll]);

  useEffect(() => {
    if (!ready) return;
    if (userId) void load();
    else setSync("device");
  }, [ready, userId, load]);

  const addWallet = useCallback(
    async (address: string, label: string, source: WalletSource, kindName?: string): Promise<AddResult> => {
      const check = checkAddress(address);
      if (!check.ok) return check;
      const current = listRef.current;
      writeForgotten(readForgotten().filter((item) => item !== check.address));
      if (current.some((row) => row.address === check.address)) return { ok: true, address: check.address };
      if (current.length >= MAX_WALLETS)
        return { ok: false, reason: `You can save up to ${MAX_WALLETS} wallets. Delete one first.` };
      const wallet: SavedWallet = {
        address: check.address,
        label: cleanLabel(label, defaultLabel(current, source, kindName)),
        source,
      };
      setWallets([...current, wallet]);
      if (!userId) return { ok: true, address: check.address };
      try {
        const result = await add({ data: wallet });
        setWallets(result.wallets);
        if (result.full) return { ok: false, reason: `You can save up to ${MAX_WALLETS} wallets. Delete one first.` };
        return { ok: true, address: check.address };
      } catch {
        setSync("error");
        return { ok: true, address: check.address };
      }
    },
    [userId, add],
  );

  const renameWallet = useCallback(
    async (address: string, label: string) => {
      const clean = cleanLabel(label);
      setWallets((current) => current.map((row) => (row.address === address ? { ...row, label: clean } : row)));
      if (!userId) return true;
      try {
        await rename({ data: { address, label: clean } });
        return true;
      } catch {
        setSync("error");
        return false;
      }
    },
    [userId, rename],
  );

  const removeWallet = useCallback(
    async (address: string) => {
      const removed = listRef.current.find((row) => row.address === address) ?? null;
      setWallets((current) => current.filter((row) => row.address !== address));
      writeForgotten([...readForgotten().filter((item) => item !== address), address]);
      if (!userId) return removed;
      try {
        const result = await remove({ data: { address } });
        setWallets(result.wallets);
      } catch {
        setSync("error");
      }
      return removed;
    },
    [userId, remove],
  );

  /** Puts a just-removed wallet back (the Undo on the toast). */
  const restoreWallet = useCallback(
    async (wallet: SavedWallet) => {
      await addWallet(wallet.address, wallet.label, wallet.source);
    },
    [addWallet],
  );

  const isForgotten = useCallback((address: string) => readForgotten().includes(address), []);

  return { wallets, ready, sync, retry: () => load(true), addWallet, renameWallet, removeWallet, restoreWallet, isForgotten };
}
