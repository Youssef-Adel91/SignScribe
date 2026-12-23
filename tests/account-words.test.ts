import { describe, expect, it, vi } from 'vitest';
import type { AccountApi } from '../src/account/api';
import { AccountWordsSender } from '../src/account/WordsSender';
import { Refused } from '../src/content/store';
import { CONTENT_ICONS, emptyContent, type UserContent } from '../src/content/model';

function api() {
  let saved: unknown = null;
  return {
    loadWords: vi.fn(async () => saved),
    saveWords: vi.fn(async (_u: string, w: unknown) => {
      saved = w;
    }),
  } as unknown as AccountApi;
}

describe('AccountWordsSender', () => {
  it('saves an added word to the account and returns the full list', async () => {
    const a = api();
    const s = new AccountWordsSender(a, 'u1');
    const op = { op: 'add', place: 'Shop', item: { id: 'uabc1', word: 'Receipt', icon: CONTENT_ICONS[0] } } as never;
    const out: UserContent = await s.put('x', op);
    expect(out.Shop.added.map((i) => i.word)).toContain('Receipt');
    expect(a.saveWords).toHaveBeenCalledOnce();
    expect((await s.list()).Shop.added).toHaveLength(1);
  });

  it('refuses an invalid change without saving', async () => {
    const a = api();
    const s = new AccountWordsSender(a, 'u1');
    await expect(s.put('x', { op: 'add', place: 'Nowhere', item: {} } as never)).rejects.toBeInstanceOf(Refused);
    expect(a.saveWords).not.toHaveBeenCalled();
  });

  it('starts from an empty list when the account has none', async () => {
    expect(await new AccountWordsSender(api(), 'u1').list()).toEqual(emptyContent());
  });
});
