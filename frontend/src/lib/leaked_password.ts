/** Whether a password is in Have I Been Pwned's list of passwords from known data leaks. The password
 *  never leaves the browser, nor does its full hash: only the hash's first five characters are sent,
 *  and the hundreds of leaked hashes that begin with them are compared here. */
export const LEAKS = "https://api.pwnedpasswords.com";

export async function isLeaked(password: string): Promise<boolean> {
  try {
    const bytes = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const answer = await fetch(`${LEAKS}/range/${hash.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" }, // made-up lines, so the answer's size gives nothing away
      signal: AbortSignal.timeout(5_000),
    });
    if (!answer.ok) return false;
    // "REST_OF_HASH:times seen"; the made-up lines were seen 0 times.
    return (await answer.text()).split("\n").some((line) => {
      const [rest, seen] = line.trim().split(":");
      return rest === hash.slice(5) && Number(seen) > 0;
    });
  } catch {
    return false; // a lookup that is down must not keep anyone out
  }
}

export const LEAKED =
  "That password has appeared in a data leak, so it is easy to guess. Choose a different one.";
