import { useEffect, useState } from "react";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setMatches(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [query]);

  return matches;
}

/** Phone: under Tailwind md (768px). */
export function useIsPhone(): boolean {
  return useMediaQuery("(max-width: 767px)");
}

/** Tablet portrait band: 768–1023px. */
export function useIsTablet(): boolean {
  return useMediaQuery("(min-width: 768px) and (max-width: 1023px)");
}

/**
 * Square / short POS terminals (e.g. TVS WKU-J4125 ~1024×768 4:3).
 * Height-led so 1024-wide panels use the touch till, not desktop FO chrome.
 */
export function useIsPosTerminal(): boolean {
  return useMediaQuery(
    "(max-height: 820px) and (min-width: 768px) and (max-width: 1400px)",
  );
}
