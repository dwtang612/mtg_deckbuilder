/** The names that still hold what is typed. None when the only one left is typed already. */
export function stillFitting(names: string[], typed: string): string[] {
  const part = typed.trim().toLowerCase();
  if (part.length < 2) return [];
  const fitting = names.filter((name) => name.toLowerCase().includes(part));
  return fitting.length === 1 && fitting[0]!.toLowerCase() === part ? [] : fitting;
}
