// Runs before a build on Vercel: a site published without its settings would look for the API
// on the visitor's own computer. Never prints a value, in case the wrong key was pasted.
const { VERCEL, NEXT_PUBLIC_API_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_KEY } = process.env;

const problems = [
  !/^https:\/\/[^/]+$/.test(NEXT_PUBLIC_API_URL ?? "") && "NEXT_PUBLIC_API_URL must be an https address",
  !/^https:\/\/[^/]+$/.test(NEXT_PUBLIC_SUPABASE_URL ?? "") &&
    "NEXT_PUBLIC_SUPABASE_URL must be an https address",
  !/^sb_publishable_./.test(NEXT_PUBLIC_SUPABASE_KEY ?? "") &&
    "NEXT_PUBLIC_SUPABASE_KEY must be the publishable key (sb_publishable_...), never the secret one",
].filter(Boolean);

if (VERCEL && problems.length) {
  console.error(`Check the project's environment variables:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
