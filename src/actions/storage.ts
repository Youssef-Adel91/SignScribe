import { recognizerOf, type Take } from './guide';
import type { DollarRecognizer } from '../recognition/dollarP';

/** the recordings of this browser: person -> takes. Movement data of people: never sent anywhere. */
export type People = Record<string, Take[]>;
const KEY = 'signscribe.actions.v1';
/** the moving letters J and Z are kept apart from the body actions */
export const LETTERS_KEY = 'signscribe.moving-letters.v1';

export function loadPeople(key = KEY): People {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? '{}') as People) ?? {};
  } catch {
    return {};
  }
}

/** false when this browser cannot keep them */
export function savePeople(p: People, key = KEY): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

/**
 * `?jz=1`: the spelling screens use the J and Z recorded in this browser (`/?actions=1&letters=1`) instead of the two
 * examples of the model file. Null without the flag or without both letters. The recordings are in parts of the picture; the
 * app follows the finger in pixels, so they are stretched to the shape of the camera picture (16:9).
 */
export function ownMovingLetters(search = window.location.search): DollarRecognizer | null {
  if (new URLSearchParams(search).get('jz') !== '1') return null;
  const takes = Object.values(loadPeople(LETTERS_KEY)).flat();
  if (!['J', 'Z'].every((l) => takes.some((t) => t.label === l))) return null;
  return recognizerOf(
    takes.map((t) => ({ ...t, points: t.points.map(([x, y]) => [x * 1280, y * 720]) })),
  );
}
