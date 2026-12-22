import { useEffect, useState } from 'react';

/**
 * Tracks a CSS media query reactively. Defaults to false on SSR/first render
 * unless window.matchMedia is available synchronously so mobile mounts directly
 * into the right branch without double-mounting child components.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }
    // Legacy Safari fallback
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, [query]);

  return matches;
}
