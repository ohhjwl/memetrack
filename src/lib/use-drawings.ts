import { useEffect, useState } from "react";
import { drawKey, MAX_DRAWINGS, readDrawings, type DrawColor, type DrawItem, type DrawKind } from "@/lib/draw-core";

export type Tool = DrawKind | "cursor";

/** A coin's drawings on this device (the same ones Lite's chart shows) and the tool being used. */
export function useDrawings(id: string) {
  const [state, setState] = useState<{ id: string; items: DrawItem[]; past: DrawItem[][] }>({ id: "", items: [], past: [] });
  const [tool, setTool] = useState<Tool>("cursor");
  const [picked, setPicked] = useState<string | null>(null);
  const [ink, setInk] = useState<DrawColor>("fg");
  const [width, setWidth] = useState(1.5);
  const [dash, setDash] = useState(false);
  const [emoji, setEmoji] = useState("🚀");
  const [text, setText] = useState("Note");
  const [magnet, setMagnet] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setState({ id, items: readDrawings(localStorage.getItem(drawKey(id))), past: [] });
    setPicked(null);
    setTool("cursor");
  }, [id]);
  const items = state.id === id ? state.items : [];
  /** `before`: what Undo goes back to, when it isn't what's on screen (a drag). */
  const change = (next: DrawItem[], before: DrawItem[] = items) => {
    const kept = next.slice(-MAX_DRAWINGS);
    setState({ id, items: kept, past: [...state.past, before].slice(-40) });
    save(id, kept);
  };
  const undo = () => {
    const last = state.past[state.past.length - 1];
    if (!last) return;
    setPicked(null);
    setState({ id, items: last, past: state.past.slice(0, -1) });
    save(id, last);
  };
  /** Colour, width and dashes go to the picked drawing, or to the next one. */
  const style = (patch: { color?: DrawColor; w?: number; dash?: boolean }) => {
    if (patch.color) setInk(patch.color);
    if (patch.w) setWidth(patch.w);
    if (patch.dash != null) setDash(patch.dash);
    if (picked) change(items.map((row) => (row.id === picked ? { ...row, ...patch } : row)));
  };
  const remove = () => {
    change(picked ? items.filter((row) => row.id !== picked) : []);
    setPicked(null);
  };
  return { id, items, change, undo, canUndo: state.past.length > 0, tool, setTool, picked, setPicked, ink, width, dash, style, remove, emoji, setEmoji, text, setText, magnet, setMagnet, hidden, setHidden, open, setOpen };
}
export type Drawings = ReturnType<typeof useDrawings>;

function save(id: string, items: DrawItem[]) {
  try {
    localStorage.setItem(drawKey(id), JSON.stringify(items));
  } catch {
    /* storage is full: the drawings last until the page closes */
  }
}
