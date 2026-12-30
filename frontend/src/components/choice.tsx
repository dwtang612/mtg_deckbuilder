import { fade } from "@/lib/fade";

/** A small switch between a few named options, such as two views. */
export function Choice<T extends string>({
  label,
  start = false,
  wide = false,
  options,
  value,
  onChange,
}: {
  label: string;
  /** At the start of its row, rather than pushed to the end. */
  start?: boolean;
  /** As wide as a phone's page. */
  wide?: boolean;
  options: Partial<Record<T, string>>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={`flex max-w-full rounded-xl bg-ink/7 p-[0.1875rem] ${start ? "" : "ml-auto"} ${wide ? "max-sm:*:flex-1" : ""}`}>
      {(Object.entries(options) as [T, string][]).map(([key, text]) => (
        <button
          key={key}
          aria-pressed={value === key}
          onClick={() => fade(() => onChange(key))}
          className="press min-h-7.5 rounded-md px-3 text-[0.8125rem] font-medium whitespace-nowrap text-muted hover:text-ink aria-pressed:bg-ink/12 pointer-coarse:min-h-9 aria-pressed:text-ink"
        >
          {text}
        </button>
      ))}
    </div>
  );
}
