import { useSyncExternalStore } from "react";

/** Below Tailwind's `sm`, where a page is a phone's. For what differs in more than looks. */
const PHONE = "(width < 40rem)";

const follow = (changed: () => void) => {
  const query = matchMedia(PHONE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** False in the built page, which knows no screen. */
export const usePhone = () => useSyncExternalStore(follow, () => matchMedia(PHONE).matches, () => false);
