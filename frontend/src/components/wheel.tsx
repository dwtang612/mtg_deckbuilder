/** The logo: a ship's wheel, in the color of the text around it. The browser tab's copy is
 *  `app/icon.svg`; the link preview's is in `scripts/link_preview.html`. */
export function Wheel({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className={className} fill="none" stroke="currentColor" strokeLinecap="round">
      <circle cx="32" cy="32" r="18.5" strokeWidth="5" />
      <circle cx="32" cy="32" r="6" strokeWidth="4" />
      <path strokeWidth="3.5" d="M32 25L32 8M36.9 27.1L49 15M39 32L56 32M36.9 36.9L49 49M32 39L32 56M27.1 36.9L15 49M25 32L8 32M27.1 27.1L15 15" />
      <path strokeWidth="6" d="M32 7L32 3.5M49.7 14.3L52.2 11.8M57 32L60.5 32M49.7 49.7L52.2 52.2M32 57L32 60.5M14.3 49.7L11.8 52.2M7 32L3.5 32M14.3 14.3L11.8 11.8" />
    </svg>
  );
}
