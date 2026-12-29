/** The names that still hold what is typed, those starting with it first. A name typed in full needs
 *  no help. */
export function stillFitting(names: string[], typed: string): string[] {
  const part = typed.trim().toLowerCase();
  if (part.length < 2) return [];
  const fitting = names.filter((name) => name.toLowerCase().includes(part) && name.toLowerCase() !== part);
  const starts = (name: string) => name.toLowerCase().startsWith(part);
  return [...fitting.filter(starts), ...fitting.filter((name) => !starts(name))];
}

/** What to write after the typed text: the rest of the name, or, if it starts differently, all of it. */
export function restOf(name: string, typed: string): string {
  return name.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : `  →  ${name}`;
}
