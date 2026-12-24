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

export const MIN_PASSWORD = 10;
