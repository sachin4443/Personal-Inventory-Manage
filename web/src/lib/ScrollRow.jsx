import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** A side-scrolling row that shows it can scroll: soft edges where more is hidden, and ‹ › buttons
    (on screens with a mouse; touch users swipe). The row itself keeps its own class and layout. */
export function ScrollRow({ className, children, label, ...rest }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdge({ left: el.scrollLeft > 4, right: max > 4 && el.scrollLeft < max - 4 });
  }, []);
  useEffect(() => {
    check();
    const el = ref.current;
    if (!el) return undefined;
    el.addEventListener('scroll', check, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    if (ro) ro.observe(el);
    return () => { el.removeEventListener('scroll', check); if (ro) ro.disconnect(); };
  }, [check, children]);
  const go = (dir) => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' });
  };
  return (
    <div className={'srow' + (edge.left ? ' at-l' : '') + (edge.right ? ' at-r' : '')}>
      <div ref={ref} className={className} {...rest}>{children}</div>
      {edge.left && <button type="button" className="srow-btn l" aria-label={`Scroll ${label || 'row'} left`} onClick={() => go(-1)}><ChevronLeft size={18} /></button>}
      {edge.right && <button type="button" className="srow-btn r" aria-label={`Scroll ${label || 'row'} right`} onClick={() => go(1)}><ChevronRight size={18} /></button>}
    </div>
  );
}
