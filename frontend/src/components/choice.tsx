/** A small switch between a few named options, such as two views. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="ml-auto flex rounded-md border border-line p-0.5">
      {(Object.entries(options) as [T, string][]).map(([key, text]) => (
        <button
          key={key}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className="min-h-9 rounded px-3 text-sm whitespace-nowrap text-muted aria-pressed:bg-raised aria-pressed:text-ink"
        >
          {text}
        </button>
      ))}
    </div>
  );
}
