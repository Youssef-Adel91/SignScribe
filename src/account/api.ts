import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { PlaceName } from '../nlp/protocol';

export interface AccountSession {
  access_token: string;
  refresh_token: string;
}
export interface AccountUser {
  id: string;
  email: string;
  name: string;
}
export interface Signed {
  user: AccountUser;
  /** null when the project asks the person to confirm the e-mail first */
  session: AccountSession | null;
}
export interface Progress {
  screen: number;
  place: PlaceName;
}

/** Everything the app asks of the account service. The Supabase version is below; tests use a fake. */
export interface AccountApi {
  signUp(email: string, password: string, name: string): Promise<Signed>;
  signIn(email: string, password: string): Promise<Signed>;
  /** log in again with a session kept on this computer (the face login) */
  restore(session: AccountSession): Promise<Signed>;
  signOut(): Promise<void>;
  loadSettings(userId: string): Promise<Record<string, unknown> | null>;
  saveSettings(userId: string, settings: Record<string, unknown>): Promise<void>;
  loadProgress(userId: string): Promise<Progress | null>;
  saveProgress(userId: string, p: Progress): Promise<void>;
  loadWords(userId: string): Promise<unknown>;
  saveWords(userId: string, words: unknown): Promise<void>;
  /** the service renewed the tokens: keep the copy on this computer current */
  onSession(cb: (s: AccountSession | null) => void): () => void;
}

const nameOf = (u: { id: string; email?: string; user_metadata?: Record<string, unknown> }): AccountUser => ({
  id: u.id,
  email: u.email ?? '',
  name: typeof u.user_metadata?.name === 'string' ? u.user_metadata.name : '',
});

function fail(e: { message: string } | null): void {
  if (e) throw new Error(e.message);
}

export function createSupabaseApi(url: string, key: string): AccountApi {
  const db: SupabaseClient = createClient(url, key, {
    // the app keeps its own copy of the tokens for the face login; the library need not
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });
  const upsert = async (table: string, row: Record<string, unknown>) =>
    fail((await db.from(table).upsert({ ...row, updated_at: new Date().toISOString() })).error);
  const one = async <T>(table: string, column: string, userId: string): Promise<T | null> => {
    const { data, error } = await db.from(table).select(column).eq('user_id', userId).maybeSingle();
    fail(error);
    return (data as T | null) ?? null;
  };
  const signed = (d: { user: Parameters<typeof nameOf>[0] | null; session: AccountSession | null }): Signed => {
    if (!d.user) throw new Error('No account came back');
    return { user: nameOf(d.user), session: d.session && { access_token: d.session.access_token, refresh_token: d.session.refresh_token } };
  };
  return {
    async signUp(email, password, name) {
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { name } } });
      fail(error);
      const s = signed(data);
      if (s.session) await upsert('profiles', { user_id: s.user.id, display_name: name });
      return { ...s, user: { ...s.user, name } };
    },
    async signIn(email, password) {
      const { data, error } = await db.auth.signInWithPassword({ email, password });
      fail(error);
      return signed(data);
    },
    async restore(session) {
      const { data, error } = await db.auth.setSession(session);
      fail(error);
      return signed(data);
    },
    async signOut() {
      fail((await db.auth.signOut()).error);
    },
    async loadSettings(userId) {
      const r = await one<{ settings: Record<string, unknown> }>('user_settings', 'settings', userId);
      return r?.settings ?? null;
    },
    saveSettings: (userId, settings) => upsert('user_settings', { user_id: userId, settings }),
    async loadProgress(userId) {
      const r = await one<{ screen: number; place: PlaceName }>('user_progress', 'screen, place', userId);
      return r ? { screen: r.screen, place: r.place } : null;
    },
    saveProgress: (userId, p) => upsert('user_progress', { user_id: userId, screen: p.screen, place: p.place }),
    async loadWords(userId) {
      return (await one<{ words: unknown }>('user_words', 'words', userId))?.words ?? null;
    },
    saveWords: (userId, words) => upsert('user_words', { user_id: userId, words }),
    onSession(cb) {
      const { data } = db.auth.onAuthStateChange((_e, s) =>
        cb(s ? { access_token: s.access_token, refresh_token: s.refresh_token } : null),
      );
      return () => data.subscription.unsubscribe();
    },
  };
}
