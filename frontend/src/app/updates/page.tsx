import type { Metadata } from "next";
import { longDay } from "@/lib/format";
import { RELEASES, shown } from "@/lib/releases";

export const metadata: Metadata = { title: "What's new" };

export default function Updates() {
  return (
    <div className="max-w-2xl">
      <h1 className="title">What&apos;s new</h1>
      <div className="mt-8 divide-y divide-line border-t border-line">
        {RELEASES.map(({ version, day, title, changes }) => (
          <section key={version} aria-labelledby={`v${version}`} className="py-8">
            <h2 id={`v${version}`} className="text-xl font-semibold">
              {title}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Version {shown(version)}, <time dateTime={day}>{longDay(day)}</time>
            </p>
            <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed marker:text-brass">
              {changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
