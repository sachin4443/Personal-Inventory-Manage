/* THE brand name, written one way everywhere: "369 NUMIS" — Cormorant Garamond 700, uppercase, the figures in the
   gold accent and the word letter-spaced at half their size. Only the overall size changes by place (size = the
   figures' height in px, or set --bwm in CSS); the style never does. Colours: --bwm-num (paint of the figures, may be
   a gradient) and --bwm-word, set per theme in type.css.
   A name that does not start with figures (another site name) is written in the same style, all in the word colour. */
import React from 'react';

export function splitBrand(name) {
  const m = /^(\d+)\s*([A-Za-z].*)$/.exec(String(name || '').trim());
  return m ? [m[1], m[2].toUpperCase()] : ['', String(name || '').trim().toUpperCase()];
}

export default function BrandWordmark({ name, size, className = '', as: Tag = 'span' }) {
  // a name that is only figures ("369") would show the figures alone: the brand is always written in full
  const given = String(name || '').trim();
  const label = /[A-Za-z\u0900-\u097F]/.test(given) ? given : '369numis';
  const [num, word] = splitBrand(label);
  return (
    <Tag className={'bwm ' + className} role="img" aria-label={label} style={size ? { '--bwm': size + 'px' } : undefined}>
      {num && <b className="bwm-num" aria-hidden="true">{num}</b>}
      <i className="bwm-word" aria-hidden="true">{word}</i>
    </Tag>
  );
}
