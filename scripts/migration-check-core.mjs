// @ts-check
const NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;

/**
 * Problems with a list of migration files (top level of migrations/ only).
 * @param {Array<{ name: string, body: string }>} files
 * @returns {string[]}
 */
export function migrationProblems(files) {
  /** @type {string[]} */
  const out = [];
  /** @type {Map<string, string>} */
  const seen = new Map();
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (f.name.startsWith(".")) continue;
    const m = NAME.exec(f.name);
    if (!m) {
      out.push(`${f.name}: name must look like 0042_some_change.sql`);
      continue;
    }
    const prev = seen.get(m[1]);
    if (prev) out.push(`${f.name}: number ${m[1]} is already used by ${prev}`);
    else seen.set(m[1], f.name);
    if (!f.body.replace(/--.*$/gm, "").trim()) out.push(`${f.name}: file has no SQL`);
  }
  return out;
}
