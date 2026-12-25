/* The 369numis coin monogram: "369" on a coin with a gold rim. Inline SVG, so it is sharp at every size, needs no
   download and never shifts the layout. Colours come from theme tokens (--mono-*, in assistant.css):
   light looks get a navy coin with gold figures, dark looks (Royal Green, Luxury Black, dark mode) a gold coin with navy
   figures, so the mark always stands out from the page behind it.
   word: also writes the small "NUMIS" under the figures (only where the mark is 40 px or larger, where it can be read). */
import React from 'react';

export default function Monogram({ size = 32, word = false, className = '', title }) {
  const label = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  return (
    <svg className={'mono ' + className} width={size} height={size} viewBox="0 0 64 64" focusable="false" {...label}>
      <circle cx="32" cy="32" r="31" fill="var(--mono-ring)" />
      <circle cx="32" cy="32" r="27.5" fill="var(--mono-face)" />
      <circle cx="32" cy="32" r="24.5" fill="none" stroke="var(--mono-ring)" strokeWidth="1" strokeDasharray="1.2 2.1" opacity=".8" />
      <text x="32" y={word ? 35.5 : 39} textAnchor="middle" fill="var(--mono-ink)"
        fontFamily="'Cormorant Garamond', 'Playfair Display', Georgia, 'Times New Roman', serif" fontWeight="700"
        fontSize={word ? 21 : 24} textLength={word ? 32 : 36} lengthAdjust="spacingAndGlyphs">369</text>
      {word && <text x="32" y="46" textAnchor="middle" fill="var(--mono-ink)" fontFamily="Inter, system-ui, sans-serif" fontWeight="700"
        fontSize="6.4" letterSpacing="1.6" textLength="27" lengthAdjust="spacingAndGlyphs">NUMIS</text>}
    </svg>
  );
}
