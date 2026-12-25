/* true while a media query matches (updates on resize / rotate). Used so a part meant for one screen size is rendered
   once – not twice with one copy hidden by CSS (no duplicate search box, login or links for screen readers). */
import { useEffect, useState } from 'react';

const test = (q) => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(q).matches;

export function useMedia(q, fallback = false) {
  const [on, setOn] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? test(q) : fallback));
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const m = window.matchMedia(q); const f = () => setOn(m.matches);
    f();
    m.addEventListener ? m.addEventListener('change', f) : m.addListener(f);
    return () => (m.removeEventListener ? m.removeEventListener('change', f) : m.removeListener(f));
  }, [q]);
  return on;
}

/* the breakpoints the store uses */
export const DESKTOP = '(min-width: 860px)'; // search in the top bar, social icons in the top strip
export const SELL_IN_HEADER = '(min-width: 640px)'; // "Sell with us" shows in the header from here (website only)
