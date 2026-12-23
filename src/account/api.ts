import { createClient, isAuthApiError, type SupabaseClient } from '@supabase/supabase-js';
import type { PlaceName } from '../nlp/protocol';

export interface AccountSession {
  access_token: string;
  refresh_token: string;
}
export interface Signed {
  userId: string;
  session: AccountSession;
}
export interface Progress {
  screen: number;
  place: PlaceName;
}

/** the login kept on this computer is no longer accepted by the service (not a network problem) */
export class SessionGone extends Error {}

/** Everything the app asks of the account service. The Supabase version is below; tests use a fake. */
export interface AccountApi {
  /** a new account with no e-mail and no password: the face on this computer is the only key */
  create(): Promise<Signed>;
  /** log in again with the session kept on this computer */
  restore(session: AccountSession): Promise<Signed>;
  loadName(userId: string): Promise<string>;
  saveName(userId: string, name: string): Promise<void>;
  loadSettings(userId: string): Promise<Record<string, unknown> | null>;
  saveSettings(userId: string, settings: Record<string, unknown>): Promise<void>;
  loadProgress(userId: string): Promise<Progress | null>;
  saveProgress(userId: string, p: Progress): Promise<void>;
  loadWords(userId: string): Promise<unknown>;
  saveWords(userId: string, words: unknown): Promise<void>;
  /** the service renewed the tokens of this account: the copy on this computer must follow, the old one stops working */
  onSession(cb: (userId: string, s: AccountSession) => void): () => void;
}

export function createSupabaseApi(url: string, key: string): AccountApi {
  const db: SupabaseClient = createClient(url, key, {
    // the app keeps the tokens itself, one entry per face
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });
  const upsert = async (table: string, row: Record<string, unknown>) => {
    const { error } = await db.from(table).upsert({ ...row, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  };
  const one = async <T>(table: string, columns: string, userId: string): Promise<T | null> => {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as T | null) ?? null;
  };
  const signed = (d: { user: { id: string } | null; session: AccountSession | null }): Signed => {
    if (!d.user || !d.session) throw new Error('No account came back');
    const { access_token, refresh_token } = d.session;
    return { userId: d.user.id, session: { access_token, refresh_token } };
  };
  return {
    async create() {
      const { data, error } = await db.auth.signInAnonymously();
      if (error)
        throw new Error(
          error.code === 'anonymous_provider_disabled'
            ? 'Accounts without e-mail are off. In Supabase turn on Authentication > Sign In / Providers > Allow anonymous sign-ins.'
            : error.message,
        );
      return signed(data);
    },
    async restore(session) {
      const { data, error } = await db.auth.setSession(session);
      if (error) {
        const gone = isAuthApiError(error) && error.status < 500 && error.status !== 429;
        throw gone ? new SessionGone(error.message) : new Error(error.message);
      }
      return signed(data);
    },
    async loadName(userId) {
      const r = await one<{ display_name: string }>('profiles', 'display_name', userId);
      return r?.display_name ?? '';
    },
    saveName: (userId, name) => upsert('profiles', { user_id: userId, display_name: name }),
    async loadSettings(userId) {
      const r = await one<{ settings: Record<string, unknown> }>(
        'user_settings',
        'settings',
        userId,
      );
      return r?.settings ?? null;
    },
    saveSettings: (userId, settings) => upsert('user_settings', { user_id: userId, settings }),
    loadProgress: (userId) => one<Progress>('user_progress', 'screen, place', userId),
    saveProgress: (userId, p) =>
      upsert('user_progress', { user_id: userId, screen: p.screen, place: p.place }),
    async loadWords(userId) {
      return (await one<{ words: unknown }>('user_words', 'words', userId))?.words ?? null;
    },
    saveWords: (userId, words) => upsert('user_words', { user_id: userId, words }),
    onSession(cb) {
      const { data } = db.auth.onAuthStateChange((_e, s) => {
        if (s) cb(s.user.id, { access_token: s.access_token, refresh_token: s.refresh_token });
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
