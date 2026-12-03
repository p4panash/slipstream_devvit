// How to play: five lines, each with a small drawing, worded for touch or keys: the three controls
// (the same as the in-race hints), the slipstream, and who the cars are. Plain strings so the feed card (no React)
// and the game share them.
import type { Platform } from './platform';

export type HowLine = { art: string; title: string; text: string };

const svg = (body: string): string =>
  `<svg viewBox="0 0 48 32" aria-hidden="true">${body}</svg>`;

const keycaps = (...ks: string[]): string =>
  `<span class="kcs">${ks.map((k) => `<kbd class="kc${k.length > 1 ? ' wide' : ''}">${k}</kbd>`).join('')}</span>`;

const ART_SWIPE = svg(
  '<path class="a-line" d="M6 16h36M12 10l-6 6 6 6M36 10l6 6-6 6"/><circle class="a-dot" cx="24" cy="16" r="5"/>'
);
const ART_HOLD = svg(
  '<circle class="a-ring" cx="24" cy="16" r="13"/><circle class="a-ring" cx="24" cy="16" r="8.5"/><circle class="a-dot" cx="24" cy="16" r="5"/>'
);
const ART_DRAFT = svg(
  '<rect class="a-car" x="16" y="2" width="10" height="11" rx="3"/><path class="a-wind" d="M18 15v2M21 15v2M24 15v2"/><rect class="a-me" x="16" y="19" width="10" height="11" rx="3"/><path class="a-line" d="M29 26c8-2 10-10 8-20M33 9l4-4 2 5"/>'
);
const ART_TRAP = svg(
  '<rect class="a-crate" x="6" y="9" width="14" height="14" rx="2"/><path class="a-line" d="M24 16h6M27 13l3 3-3 3"/><path class="a-trap" d="M40 9l2.4 4.6 5 .8-3.6 3.5.8 5L40 20.5 35.4 23l.8-5-3.6-3.5 5-.8z"/>'
);
const ART_FIELD = svg(
  '<rect class="a-car" x="4" y="12" width="10" height="16" rx="3"/><rect class="a-car" x="19" y="4" width="10" height="16" rx="3"/><rect class="a-me" x="34" y="12" width="10" height="16" rx="3"/>'
);

export const HOW_TITLE = 'How to play';

export const howTo = (p: Platform): HowLine[] => [
  {
    art: p === 'touch' ? ART_SWIPE : keycaps('←', '→'),
    title: 'Change lane',
    text:
      p === 'touch'
        ? 'Swipe left or right. Keep sliding to cross two lanes.'
        : '← → or A, D. Hold Shift to go all the way across.',
  },
  {
    art: p === 'touch' ? ART_HOLD : keycaps('Space'),
    title: 'Brake',
    text:
      p === 'touch'
        ? 'Hold anywhere on the screen. Brake before corners: the red band shows where.'
        : 'Hold Space. Brake before corners: the red band shows where.',
  },
  {
    art: ART_DRAFT,
    title: 'Slipstream',
    text: 'Tuck in behind a car to draft it, then change lane to slingshot past.',
  },
  {
    art: p === 'touch' ? ART_TRAP : keycaps('Enter'),
    title: 'Boxes',
    text:
      p === 'touch'
        ? 'Drive through a gold box for a Ghost (drive through cars, cones, oil and traps), a trap or oil, then swipe down to use it.'
        : 'Drive through a gold box for a Ghost (drive through cars, cones, oil and traps), a trap or oil, then press Enter to use it.',
  },
  {
    art: ART_FIELD,
    title: 'Real redditors',
    text: "Every car is a redditor's race from earlier today, and they're solid. Your race joins the grid for the next drivers.",
  },
];

/** The card's inner HTML (the feed card builds it with this; the game renders the same lines). */
export const howToHtml = (p: Platform): string =>
  `<p class="howto-title">${HOW_TITLE}</p><ul class="howto-list">${howTo(p)
    .map(
      (l) =>
        `<li><span class="howto-art">${l.art}</span><span><b>${l.title}</b>${l.text}</span></li>`
    )
    .join('')}</ul>`;
