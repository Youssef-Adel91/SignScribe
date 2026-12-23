import type { AccountApi, AccountSession, AccountUser, Progress } from './api';

/**
 * The person's account: sign up, log in (face first, e-mail and password as the fallback), and what is kept on it.
 * Face data never goes here. The face ID is a short random label made by the local face tool; this store only
 * remembers, on THIS computer, which account that label belongs to. See docs/ACCOUNT.md.
 */
export type Panel = 'choose' | 'signup' | 'login' | 'face' | 'done' | 'closed';
export interface AccountState {
  /** the gate is shown until the person is in or chose to go on without an account */
  status: 'out' | 'busy' | 'in' | 'guest';
  panel: Panel;
  user: AccountUser | null;
  progress: Progress | null;
  /** a face ID is linked to this account on this computer */
  faceLinked: boolean;
  error: string;
  notice: string;
}

export interface Storage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const LINKS = 'signscribe.account.facelinks.v1';
type Links = Record<string, { email: string; session: AccountSession }>;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function checkSignup(name: string, email: string, password: string): string | null {
  if (!name.trim() || name.trim().length > 60) return 'Write your name (up to 60 letters).';
  if (!EMAIL.test(email.trim())) return 'That e-mail does not look right.';
  if (password.length < 6) return 'The password needs at least 6 characters.';
  return null;
}

export class AccountStore {
  private state: AccountState = {
    status: 'out',
    panel: 'choose',
    user: null,
    progress: null,
    faceLinked: false,
    error: '',
    notice: '',
  };
  private readonly listeners = new Set<() => void>();
  private session: AccountSession | null = null;
  private unsub: (() => void) | null = null;

  constructor(
    readonly api: AccountApi,
    private readonly storage: Storage,
  ) {
    this.unsub = api.onSession((s) => this.renewed(s));
  }

  dispose(): void {
    this.unsub?.();
  }
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  get = (): AccountState => this.state;
  private set(p: Partial<AccountState>): void {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }

  private links(): Links {
    try {
      const v: unknown = JSON.parse(this.storage.getItem(LINKS) ?? '{}');
      return v && typeof v === 'object' ? (v as Links) : {};
    } catch {
      return {};
    }
  }
  private saveLinks(l: Links): void {
    try {
      this.storage.setItem(LINKS, JSON.stringify(l));
    } catch {
      /* blocked storage: the face login is simply not offered next time */
    }
  }
  /** true when this face ID belongs to an account on this computer */
  hasLink(faceId: string): boolean {
    return SAFE_ID.test(faceId) && faceId in this.links();
  }
  /** the face ID of the person who is in, if one was linked */
  private linkedId(): string | null {
    const email = this.state.user?.email;
    return Object.entries(this.links()).find(([, v]) => v.email === email)?.[0] ?? null;
  }
  /** keep the saved tokens of every link of this e-mail current (the service renews them) */
  private renewed(s: AccountSession | null): void {
    this.session = s;
    const email = this.state.user?.email;
    if (!s || !email) return;
    const l = this.links();
    let changed = false;
    for (const v of Object.values(l)) {
      if (v.email !== email) continue;
      v.session = s;
      changed = true;
    }
    if (changed) this.saveLinks(l);
  }

  setPanel(panel: Panel): void {
    this.set({ panel, error: '', notice: '' });
  }
  skip(): void {
    this.set({ status: 'guest', error: '', notice: '' });
  }

  private async enter(user: AccountUser, session: AccountSession | null): Promise<void> {
    this.session = session;
    const [progress] = await Promise.all([this.api.loadProgress(user.id).catch(() => null)]);
    this.set({
      status: 'in',
      panel: 'done',
      user,
      progress,
      faceLinked: false,
      error: '',
      notice: '',
    });
    this.set({ faceLinked: this.linkedId() !== null });
  }

  private async run(job: () => Promise<void>): Promise<void> {
    this.set({ status: 'busy', error: '', notice: '' });
    try {
      await job();
    } catch (e) {
      this.set({ status: 'out', error: e instanceof Error ? e.message : 'Something went wrong.' });
    }
  }

  signUp(name: string, email: string, password: string): Promise<void> {
    const bad = checkSignup(name, email, password);
    if (bad) {
      this.set({ error: bad });
      return Promise.resolve();
    }
    return this.run(async () => {
      const r = await this.api.signUp(email.trim(), password, name.trim());
      if (!r.session) {
        this.set({
          status: 'out',
          panel: 'login',
          notice: 'Account created. Open the e-mail we sent, confirm it, then log in.',
        });
        return;
      }
      await this.enter(r.user, r.session);
    });
  }

  signIn(email: string, password: string): Promise<void> {
    if (!EMAIL.test(email.trim()) || !password) {
      this.set({ error: 'Write your e-mail and password.' });
      return Promise.resolve();
    }
    return this.run(async () => {
      const r = await this.api.signIn(email.trim(), password);
      await this.enter(r.user, r.session);
    });
  }

  /** the face tool recognised this face ID and the person said "That's me" */
  faceLogin(faceId: string): Promise<void> {
    const link = SAFE_ID.test(faceId) ? this.links()[faceId] : undefined;
    if (!link) {
      this.set({ error: 'No account is linked to this face on this computer. Use e-mail and password.' });
      return Promise.resolve();
    }
    return this.run(async () => {
      const r = await this.api.restore(link.session);
      await this.enter(r.user, r.session ?? link.session);
    });
  }

  /** after a sign up or log in, tie the confirmed face ID to this account (this computer only) */
  linkFace(faceId: string): boolean {
    const { user } = this.state;
    if (!user || !this.session || !SAFE_ID.test(faceId)) return false;
    const l = this.links();
    l[faceId] = { email: user.email, session: this.session };
    this.saveLinks(l);
    this.set({ faceLinked: true, notice: 'Face ID linked to your account on this computer.' });
    return true;
  }

  async signOut(): Promise<void> {
    await this.api.signOut().catch(() => undefined);
    this.session = null;
    this.set({ status: 'out', panel: 'choose', user: null, progress: null, faceLinked: false, error: '', notice: '' });
  }

  /** what the account keeps; failures never stop the person (the app works offline) */
  async loadSettings(): Promise<Record<string, unknown> | null> {
    return this.state.user ? this.api.loadSettings(this.state.user.id).catch(() => null) : null;
  }
  async saveSettings(s: Record<string, unknown>): Promise<void> {
    if (this.state.user) await this.api.saveSettings(this.state.user.id, s).catch(() => undefined);
  }
  async saveProgress(p: Progress): Promise<void> {
    if (this.state.user) await this.api.saveProgress(this.state.user.id, p).catch(() => undefined);
  }
}
