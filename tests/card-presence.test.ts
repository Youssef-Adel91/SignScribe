import { describe, expect, it } from 'vitest';
import { CARD_PRESENCE_MS, cardPresent } from '../src/cards/presence';
import { HAND_LOST_MS } from '../src/vision/controller';

describe('a card in view counts as presence on screen 10 (no hand-lost notice)', () => {
  it('the hold-to-add box or any tracked card is presence', () => {
    expect(cardPresent(true, 0, null, 0)).toBe(true);
    expect(cardPresent(false, 2, null, 0)).toBe(true); // a card of another place, or not being added
  });
  it('a card seen a moment ago still counts, so a flickering detector does not open the notice', () => {
    expect(cardPresent(false, 0, 1000, 1000 + CARD_PRESENCE_MS - 1)).toBe(true);
    expect(cardPresent(false, 0, 1000, 1000 + CARD_PRESENCE_MS)).toBe(false);
    // a gap of one hand-lost period (the time that opened the notice before) is covered
    expect(CARD_PRESENCE_MS).toBeGreaterThan(HAND_LOST_MS);
  });
  it('no card ever seen and no hand: not present (the notice can still open)', () => {
    expect(cardPresent(false, 0, null, 5000)).toBe(false);
  });
});
