import type { Metadata } from "next";
import { longDay } from "@/lib/format";
import { GROUPS, RELEASES, shown } from "@/lib/releases";

export const metadata: Metadata = { title: "Release Notes" };

export default function Updates() {
  return (
    <div className="max-w-2xl">
      <h1 className="title">Release Notes</h1>
      <div className="mt-8 divide-y divide-line border-t border-line">
        {RELEASES.map(({ version, day, title, ...changes }) => (
          <section key={version} aria-labelledby={`v${version}`} className="py-8">
            <h2 id={`v${version}`} className="text-xl font-semibold">
              {title}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Version {shown(version)}, <time dateTime={day}>{longDay(day)}</time>
            </p>
            {GROUPS.map(
              ([group, name]) =>
                changes[group] && (
                  <div key={group} className="mt-5">
                    <h3 className="font-semibold">{name}</h3>
                    <ul className="mt-2 list-disc space-y-2 pl-5 leading-relaxed marker:text-accent">
                      {changes[group].map((change) => (
                        <li key={change}>{change}</li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
