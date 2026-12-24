/** Supabase's error codes in our words. Unknown ones get a general sentence, so a raw
 *  provider message is never shown. */
const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password do not match an account.",
  email_not_confirmed: "Confirm your email first: open the link we sent you, then sign in.",
  user_already_exists: "That email already has an account. Sign in instead.",
  email_exists: "That email already has an account. Sign in instead.",
  otp_expired: "That link has expired or was already used. Ask for a new one.",
  weak_password: "That password is too easy to guess. Use a longer or less common one.",
  same_password: "That is already your password. Choose a different one.",
  email_address_invalid: "That email address does not look right.",
  email_address_not_authorized: "We cannot send email to that address yet.",
  captcha_failed: "The check that you are a person did not pass. Try again.",
  signup_disabled: "New accounts are closed for now.",
  over_email_send_rate_limit: "Too many emails were sent. Try again in an hour.",
  over_request_rate_limit: "Too many tries. Wait a few minutes.",
};

export function authMessage(error: { code?: string; status?: number }): string {
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code]!;
  if (!error.status) return "Sign-in could not be reached. Check your connection and try again.";
  return "That did not work. Try again shortly.";
}

/** Why Cloudflare's check could not be made, from its error code. */
export function checkMessage(code?: string): string {
  if (!code)
    return "Cloudflare could not check that you are a person. Allow challenges.cloudflare.com in your ad blocker if you use one, then try again.";
  // The widget works only at the addresses listed for it: not on Vercel's copies of the site.
  if (code === "110200") return "Signing in works at mtgdeckwright.com, not at this address.";
  return `Cloudflare could not check that you are a person (code ${code}). Try again, or try a private window: a browser extension or a VPN can cause this.`;
}

export const MIN_PASSWORD = 10;
