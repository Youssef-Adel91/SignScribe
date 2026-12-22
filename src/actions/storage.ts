import type { Take } from './guide';

/** the recordings of body actions of this browser: person -> takes. Movement data of people: never sent anywhere. */
export type People = Record<string, Take[]>;
const KEY = 'signscribe.actions.v1';

export function loadPeople(): People {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as People) ?? {};
  } catch {
    return {};
  }
}

/** false when this browser cannot keep them */
export function savePeople(p: People): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}
