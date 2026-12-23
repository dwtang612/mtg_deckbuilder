import { useState, type KeyboardEvent, type PointerEvent } from "react";

/** Reads a chart one mark at a time, by pointer or arrow keys. `place` is where a mark stands
 *  across the chart, in percent. Spread `props` on the plot; `at` is the mark being read. */
export function useReader(marks: number, place: (i: number) => number) {
  const [chosen, setAt] = useState<number | null>(null);
  const at = chosen !== null && chosen < marks ? chosen : null;
  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const here = ((e.clientX - box.left) / box.width) * 100;
    let nearest = 0;
    for (let i = 1; i < marks; i++)
      if (Math.abs(place(i) - here) < Math.abs(place(nearest) - here)) nearest = i;
    setAt(nearest);
  };
  const props = {
    role: "slider",
    tabIndex: 0,
    "aria-valuemin": 0,
    "aria-valuemax": marks - 1,
    "aria-valuenow": at ?? marks - 1,
    onPointerMove: point,
    onPointerDown: point,
    onPointerLeave: () => setAt(null),
    onBlur: () => setAt(null),
    onKeyDown: (e: KeyboardEvent) => {
      const to = { ArrowLeft: (at ?? marks) - 1, ArrowRight: (at ?? -1) + 1, Home: 0, End: marks - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      setAt(Math.min(marks - 1, Math.max(0, to)));
    },
  };
  return { at, props };
}
