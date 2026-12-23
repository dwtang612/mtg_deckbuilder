/** What a link in one of our emails asks for. Its code comes after a "#", which browsers never send
 *  to a server, so it is in nobody's request logs. */
export type EmailLink = { token: string; type: "email" | "recovery" };

export function readEmailLink(hash: string): EmailLink | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const token = params.get("token_hash") ?? "";
  const type = params.get("type");
  if (!/^[\w-]{20,200}$/.test(token)) return null;
  return type === "email" || type === "recovery" ? { token, type } : null;
}
