/* The 369numis coin logo (the brand's own mark: "369 NUMIS" on an ivory coin with navy and gold rings), used by the
   assistant: the chat button, the chat header and next to each assistant reply.
   Small transparent WebP files (64 px, 128 px for sharp phones; 3–10 KB), made by branding/make_coin_sizes.py from the
   same source as the sign-in logo. width/height are set, so nothing moves while it loads. The coin carries its own gold
   rim, so the same picture reads on Pearl White, Royal Green and Luxury Black. */
import React from 'react';

const SRC = '/img/numis-coin-logo-64.webp';
const SRCSET = '/img/numis-coin-logo-64.webp 64w, /img/numis-coin-logo-128.webp 128w, /img/numis-coin-logo-280.webp 280w';

export default function Monogram({ size = 32, className = '', title }) {
  const label = title ? { alt: title } : { alt: '', 'aria-hidden': true };
  return (
    <img className={'mono ' + className} src={SRC} srcSet={SRCSET} sizes={size + 'px'} width={size} height={size}
      decoding="async" draggable="false" {...label} />
  );
}
