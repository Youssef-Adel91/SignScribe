/**
 * On screen 10 a hand holding a card is often hidden by the card, so a card in view counts as presence and the
 * "hand lost" notice (screen 08) does not open. A card counts as in view when the hold-to-add box is shown, when the
 * tracker has any confirmed card (of any place), or when the detector saw a card less than CARD_PRESENCE_MS ago:
 * a first, weak detector flickers, and a one-second gap must not open the notice.
 */
export const CARD_PRESENCE_MS = 1500;

export function cardPresent(
  boxShown: boolean,
  trackedCards: number,
  lastCardAt: number | null,
  now: number,
): boolean {
  if (boxShown || trackedCards > 0) return true;
  return lastCardAt !== null && now - lastCardAt < CARD_PRESENCE_MS;
}
