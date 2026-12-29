/** Lower case, without accents, and letter for letter as long as the name: "Nazgûl" is "nazgul". */
const plain = (text: string) =>
  [...text.normalize("NFC")]
    .map((letter) => letter.normalize("NFD")[0]!)
    .join("")
    .replaceAll("’", "'") // as phones type it
    .toLowerCase();

/** The names that still hold what is typed, those starting with it first. A name typed in full needs
 *  no help. */
export function stillFitting(names: string[], typed: string): string[] {
  const part = plain(typed.trim());
  if (part.length < 2) return [];
  const fitting = names.filter((name) => plain(name).includes(part) && plain(name) !== part);
  const starts = (name: string) => plain(name).startsWith(part);
  return [...fitting.filter(starts), ...fitting.filter((name) => !starts(name))];
}

/** What to write after the typed text: the rest of the name, or, if it starts differently, all of it. */
export function restOf(name: string, typed: string): string {
  return plain(name).startsWith(plain(typed)) ? name.slice(typed.length) : `  →  ${name}`;
}
