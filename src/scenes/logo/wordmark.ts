/**
 * TESLA wordmark geometry — path data from Wikimedia Commons "Tesla_Motors.svg"
 * (simple geometric logotype; trademark of Tesla, Inc., used here for an independent concept).
 * The T is split into its top bar and its stem: the stem is the narrowed red track itself.
 *
 * Each piece describes how it assembles: `wipe` direction of its reveal mask, `slide` offset in
 * SVG units it travels from, and its local timing window inside the logo build.
 */
export interface WordmarkPiece {
  id: string;
  d: string;
  /** Mask growth: 'center-x' grows outwards from the T stem, others are directional wipes. */
  wipe: 'center-x' | 'left' | 'right' | 'down' | 'up';
  slide: [number, number];
  window: [number, number];
  outline: boolean;
}

export const WORDMARK: WordmarkPiece[] = [
  {
    id: 'T-bar',
    d: 'M28.524 388.986c0.812 3.167 3.554 6.404 7.316 7.215h11.37l0.58 0.229h7.1l0.645-0.229h11.38c3.804-0.98 6.487-4.048 7.285-7.215v-0.07h-45.676z',
    wipe: 'center-x',
    slide: [0, 0],
    window: [0.0, 0.2],
    outline: false,
  },
  {
    id: 'E-top',
    d: 'm98.795 396.163h27.011c3.758-0.749 6.551-4.058 7.334-7.265h-41.679c0.778 3.207 3.612 6.516 7.334 7.265z',
    wipe: 'right',
    slide: [-26, 0],
    window: [0.12, 0.36],
    outline: true,
  },
  {
    id: 'E-mid',
    d: 'm98.795 410.485h27.011c3.758-0.741 6.551-4.053 7.334-7.262h-41.679c0.778 3.21 3.612 6.521 7.334 7.262z',
    wipe: 'right',
    slide: [-34, 0],
    window: [0.17, 0.41],
    outline: true,
  },
  {
    id: 'E-bot',
    d: 'm98.795 425.202h27.011c3.758-0.747 6.551-4.058 7.334-7.263h-41.679c0.778 3.206 3.612 6.516 7.334 7.263z',
    wipe: 'right',
    slide: [-42, 0],
    window: [0.22, 0.46],
    outline: true,
  },
  {
    id: 'S',
    d: 'm160.398 396.094h24.954c3.762-1.093 6.921-3.959 7.691-7.136h-39.64v21.415h32.444v7.515l-25.449 0.02c-3.988 1.112-7.37 3.79-9.057 7.327l2.062-0.038h39.415v-21.944h-32.42v-7.159z',
    wipe: 'down',
    slide: [0, -10],
    window: [0.34, 0.64],
    outline: true,
  },
  {
    id: 'L',
    d: 'm245.319 425.206c3.543-1.502 5.449-4.1 6.179-7.14h-31.517l0.02-29.118-7.065 0.02v36.238h32.383z',
    wipe: 'down',
    slide: [0, -14],
    window: [0.48, 0.76],
    outline: true,
  },
  {
    id: 'A-top',
    d: 'm272.845 396.192h27.02c3.753-0.746 6.544-4.058 7.331-7.262h-41.681c0.779 3.205 3.611 6.516 7.33 7.262z',
    wipe: 'left',
    slide: [18, 0],
    window: [0.62, 0.9],
    outline: true,
  },
  {
    id: 'A-body',
    d: 'm266.601 403.28v21.912h7.027v-14.589h25.575v14.589h7.022v-21.874l-39.624-0.038z',
    wipe: 'up',
    slide: [0, 12],
    window: [0.66, 0.96],
    outline: true,
  },
];

/** Tesla "T" emblem (Wikimedia Commons "Tesla_T_symbol.svg"), viewBox 0 0 254.584 253.502. */
export const T_SYMBOL = {
  viewBox: '0 0 254.584 253.502',
  transform: 'translate(-45.84,-64.297)',
  paths: [
    'M 173.146,317.299 208.622,117.78 c 33.815,0 44.481,3.708 46.021,18.843 0,0 22.684,-8.458 34.125,-25.636 C 244.122,90.299 199.263,89.366 199.263,89.366 l -26.176,31.882 0.059,-0.004 -26.176,-31.883 c 0,0 -44.86,0.934 -89.5,21.622 11.431,17.178 34.124,25.636 34.124,25.636 1.549,-15.136 12.202,-18.844 45.79,-18.868 l 35.762,199.548',
    'm 173.132,80.157 c 36.09,-0.276 77.399,5.583 119.687,24.014 5.652,-10.173 7.105,-14.669 7.105,-14.669 C 253.697,71.213 210.406,64.954 173.127,64.797 135.85,64.954 92.561,71.214 46.34,89.502 c 0,0 2.062,5.538 7.1,14.669 42.28,-18.431 83.596,-24.29 119.687,-24.014 h 0.005',
  ],
};

/** Wordmark paths for the DOM (SVG viewBox in path coordinates). */
export const WORDMARK_VIEWBOX = '28.524 388.916 277.701 36.29';
export const WORDMARK_FULL_T =
  'm28.524 388.986c0.812 3.167 3.554 6.404 7.316 7.215h11.37l0.58 0.229v28.691h7.1v-28.691l0.645-0.229h11.38c3.804-0.98 6.487-4.048 7.285-7.215v-0.07h-45.676v0.07';
