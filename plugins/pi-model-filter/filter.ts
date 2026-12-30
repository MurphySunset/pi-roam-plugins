export function key(provider: string, model: string) {
  return JSON.stringify([provider, model]);
}
export function select<T extends { id: string; label: string }>(
  rows: T[],
  favorites: string[],
  all: boolean,
  query: string,
) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = rows.filter((row) =>
    terms.every((t) => row.label.toLowerCase().includes(t)),
  );
  const only = !all && rows.some((row) => favorites.includes(row.id));
  return only ? matches.filter((row) => favorites.includes(row.id)) : matches;
}
