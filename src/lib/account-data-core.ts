/**
 * "Download my data" and "Delete my account" (Settings > Privacy & data).
 * Pure rules + tests. The server reads which tables hold per-user rows from
 * the database itself, so tables added later are covered without edits here.
 */

/** Columns that hold the account's own id. */
export const OWNER_COLUMNS = ["user_id", "follower_id"] as const;

/** Rows we keep after a deletion (tax and accounting law, see the Privacy Policy). */
export const KEEP_ON_DELETE = new Set(["payments"]);

/** Never left in an export: push keys and endpoints are device secrets, not user data. */
export const SKIP_EXPORT_COLUMNS = new Set(["p256dh", "auth", "endpoint", "ip_hash"]);

export const DELETE_PHRASE = "DELETE";
export const EXPORT_ROW_CAP = 20_000;

export type OwnerColumn = { table: string; column: string };

/** Plain lower-case SQL identifiers only, so they can be quoted into a query safely. */
export function safeIdent(name: string): boolean {
  return /^[a-z_][a-z0-9_]{0,62}$/.test(name);
}

/** information_schema rows -> the (table, column) pairs to read or delete, sorted, unsafe names dropped. */
export function ownerColumns(rows: { table_name: string; column_name: string }[]): OwnerColumn[] {
  const owners = new Set<string>(OWNER_COLUMNS);
  const out = new Map<string, OwnerColumn>();
  for (const row of rows) {
    if (!owners.has(row.column_name) || !safeIdent(row.table_name) || !safeIdent(row.column_name)) continue;
    if (row.table_name.startsWith("_")) continue;
    out.set(`${row.table_name}.${row.column_name}`, { table: row.table_name, column: row.column_name });
  }
  return [...out.values()].sort((a, b) => a.table.localeCompare(b.table) || a.column.localeCompare(b.column));
}

export function deletePlan(columns: OwnerColumn[]): OwnerColumn[] {
  // profiles last among app tables: other cleanup may read it first.
  return columns
    .filter((c) => !KEEP_ON_DELETE.has(c.table))
    .sort((a, b) => Number(a.table === "profiles") - Number(b.table === "profiles") || a.table.localeCompare(b.table));
}

/** Strip device secrets and make values JSON-friendly (bigint, Date). */
export function cleanRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (SKIP_EXPORT_COLUMNS.has(key)) continue;
    if (typeof value === "bigint") out[key] = value.toString();
    else if (value instanceof Date) out[key] = value.toISOString();
    else out[key] = value;
  }
  return out;
}

/** Why the delete form can't go yet, or "". */
export function deleteProblem(input: { password?: unknown; phrase?: unknown }): string {
  if (typeof input.password !== "string" || !input.password) return "Type your password";
  if (typeof input.phrase !== "string" || input.phrase.trim().toUpperCase() !== DELETE_PHRASE) return `Type ${DELETE_PHRASE} to confirm`;
  return "";
}

export function exportFileName(now = new Date()): string {
  return `memetrack-my-data-${now.toISOString().slice(0, 10)}.json`;
}
