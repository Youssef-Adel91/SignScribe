import type { SecondMode } from './design';

/**
 * Which technique is compared with pointing by hand: `/?study=1` = keyboard and mouse (the first design),
 * `/?study=1&second=eyes` = the eye pointer, so both techniques are free of keyboard and mouse.
 */
export const secondFrom = (search: string): SecondMode =>
  new URLSearchParams(search).get('second') === 'eyes' ? 'eyes' : 'keyboard';

export const SECOND: SecondMode = secondFrom(
  typeof window === 'undefined' ? '' : window.location.search,
);

/**
 * What may CHOOSE a target now. Outside the study both may. During a study block only the technique of that block:
 * with 'eyes' a pointing hand chooses nothing (hand gestures such as thumbs up still work in both blocks).
 */
let chooser: 'both' | 'hand' | 'eyes' = 'both';
export const setChooser = (c: typeof chooser): void => {
  chooser = c;
};
export const eyesOnly = (): boolean => chooser === 'eyes';

/**
 * The hand-against-eyes study: words are chosen as tiles, there is no card detector and nothing is spelt. So screen 10
 * says that instead of talking about cards, and thumbs up / down count anywhere in the picture (docs/STUDY.md).
 */
export const TILE_STUDY: boolean =
  SECOND === 'eyes' &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('study') === '1';

/** the face model runs beside the hand model and slows it down: in this study it runs only for the eye block */
let faceNeeded = !TILE_STUDY;
export const setFaceNeeded = (on: boolean): void => {
  faceNeeded = on;
};
export const faceModelNeeded = (): boolean => faceNeeded;
