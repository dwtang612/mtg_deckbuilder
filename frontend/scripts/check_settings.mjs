// Runs before a build on Vercel: a site published without its settings would look for the API
// on the visitor's own computer. Never prints a value, in case the wrong key was pasted.
const {
  VERCEL,
  NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_KEY,
  NEXT_PUBLIC_TURNSTILE_KEY,
} = process.env;

const problems = [
  !/^https:\/\/[^/]+$/.test(NEXT_PUBLIC_API_URL ?? "") && "NEXT_PUBLIC_API_URL must be an https address",
  !/^https:\/\/[^/]+$/.test(NEXT_PUBLIC_SUPABASE_URL ?? "") &&
    "NEXT_PUBLIC_SUPABASE_URL must be an https address",
  !/^sb_publishable_./.test(NEXT_PUBLIC_SUPABASE_KEY ?? "") &&
    "NEXT_PUBLIC_SUPABASE_KEY must be the publishable key (sb_publishable_...), never the secret one",
  // Both start with 0x; the secret one is longer (35 characters, the site key 24).
  !/^0x[\w-]{18,28}$/.test(NEXT_PUBLIC_TURNSTILE_KEY ?? "") &&
    "NEXT_PUBLIC_TURNSTILE_KEY must be Turnstile's site key (0x..., the shorter one), never the secret key",
].filter(Boolean);

if (VERCEL && problems.length) {
  console.error(`Check the project's environment variables:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
