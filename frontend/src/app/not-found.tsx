import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-md">
      <h1 className="text-3xl font-semibold">There is no page here</h1>
      <p className="mt-3 text-muted">The address may have changed, or have a typo in it.</p>
      <Link href="/" className="button mt-6">
        Go to the front page
      </Link>
    </div>
  );
}
