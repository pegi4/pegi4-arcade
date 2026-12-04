// Inline SVG silhouettes of our own machines (teal tractor, coral combine), so HUD
// icons match the vehicles in the world. Other icons stay emoji: `svg:<id>` picks
// an SVG, anything else renders as text.
import type { JSX } from 'react';
import { PAL } from '../config/palette';
import { EXTRA_ICONS } from './iconRegistry';

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

function Tractor() {
  return (
    <svg viewBox="0 0 48 40" className="ico-svg" aria-hidden="true">
      <rect x="6" y="15" width="22" height="11" rx="3" fill={hex(PAL.tractor)} />
      <rect x="26" y="19" width="14" height="8" rx="2.5" fill={hex(PAL.tractor)} />
      <rect x="10" y="4" width="13" height="12" rx="2" fill={hex(PAL.cab)} stroke={hex(PAL.tractorDark)} strokeWidth="2" />
      <rect x="13" y="7" width="7" height="6" rx="1" fill={hex(PAL.glass)} />
      <rect x="35" y="11" width="2.6" height="9" rx="1" fill={hex(PAL.charcoal)} />
      <circle cx="13" cy="29" r="9" fill={hex(PAL.tyre)} />
      <circle cx="13" cy="29" r="4" fill={hex(PAL.rim)} />
      <circle cx="37" cy="32" r="5.5" fill={hex(PAL.tyre)} />
      <circle cx="37" cy="32" r="2.4" fill={hex(PAL.rim)} />
    </svg>
  );
}

function Combine() {
  return (
    <svg viewBox="0 0 48 40" className="ico-svg" aria-hidden="true">
      <rect x="2" y="24" width="14" height="6" rx="1.5" fill={hex(PAL.header)} />
      <rect x="12" y="12" width="28" height="15" rx="3" fill={hex(PAL.combine)} />
      <rect x="14" y="5" width="12" height="9" rx="2" fill={hex(PAL.cab)} stroke={hex(PAL.combineDark)} strokeWidth="2" />
      <rect x="17" y="7" width="7" height="5" rx="1" fill={hex(PAL.glass)} />
      <rect x="28" y="7" width="11" height="6" rx="1.5" fill={hex(PAL.combineDark)} />
      <rect x="30" y="4" width="7" height="4" rx="2" fill={hex(PAL.bead)} />
      <circle cx="20" cy="30" r="7.5" fill={hex(PAL.tyre)} />
      <circle cx="20" cy="30" r="3.4" fill={hex(PAL.rim)} />
      <circle cx="37" cy="32" r="5" fill={hex(PAL.tyre)} />
      <circle cx="37" cy="32" r="2.2" fill={hex(PAL.rim)} />
    </svg>
  );
}

const SVGS: Record<string, () => JSX.Element> = { tractor: Tractor, combine: Combine };

/** Emoji or `svg:<id>` icon. */
export function Ico({ icon, className }: { icon: string; className?: string }) {
  if (icon.startsWith('svg:')) {
    const C = SVGS[icon.slice(4)] ?? EXTRA_ICONS[icon.slice(4)];
    if (C)
      return (
        <span className={className}>
          <C />
        </span>
      );
  }
  return <span className={className}>{icon}</span>;
}
