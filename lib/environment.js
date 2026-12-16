export function parseEnvironment(text) {
  const entries = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) throw new Error(`Invalid .env line ${index + 1}`);
    const [, name, rawValue] = match;
    let value = rawValue.trim();
    if (value.length >= 2 && /^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    entries.push([name, value]);
  }
  return Object.fromEntries(entries);
}

export function readEnvironment(options) {
  if (!options?.storageKey) return {};
  return parseEnvironment(localStorage.getItem(options.storageKey) ?? options.example);
}
