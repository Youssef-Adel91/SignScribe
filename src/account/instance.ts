import { createSupabaseApi, type AccountApi } from './api';
import { AccountStore } from './store';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/**
 * The account gate is on only when a Supabase project is configured, and never in the study or collection mode
 * (those have their own start and must stay comparable between people).
 */
export const ACCOUNTS_ENABLED =
  Boolean(url && key) && params.get('study') !== '1' && params.get('collect') !== '1';

let store: AccountStore | null = null;
/** the one account store of this page (created on first use) */
export function accountStore(api?: AccountApi): AccountStore {
  if (!store) {
    if (!api && !(url && key)) throw new Error('Supabase is not configured');
    store = new AccountStore(api ?? createSupabaseApi(url as string, key as string), localStorage);
  }
  return store;
}
/** the content store id of an account: the uuid without dashes (32 letters and digits) */
export const compactId = (uuid: string): string => uuid.replace(/-/g, '');
