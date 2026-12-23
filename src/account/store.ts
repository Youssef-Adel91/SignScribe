import { SessionGone, type AccountApi, type AccountSession, type Progress } from './api';

/**
 * The person's account. The face is the only key: no e-mail, no password.
 * Face data never goes to the service. The face ID is a short random label made by the local face tool; this store
 * remembers, on THIS computer, which account that label opens. See docs/ACCOUNT.md.
 */
export type Panel = 'choose' | 'signup' | 'login' | 'done' | 'closed';
export interface AccountState {
  /** the gate is shown until the person is in or chose to go on without an account */
  status: 'out' | 'busy' | 'in' | 'guest';
  panel: Panel;
  userId: string | null;
  name: string;
  isNew: boolean;
  progress: Progress | null;
  settings: Record<string, unknown> | null;
  /** the saved data was read; until then nothing is written, so a failed read never overwrites it */
  synced: boolean;
  /** this confirmed face opens no account (yet): offer to make one */
  canCreate: string | null;
  error: string;
}

export interface Storage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export const LINKS = 'signscribe.account.facelinks.v2';
type Links = Record<string, { userId: string; session: AccountSession }>;
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const NAME_MAX = 60;

const OUT: AccountState = {
  status: 'out',
  panel: 'choose',
  userId: null,
  name: '',
  isNew: false,
  progress: null,
  settings: null,
  synced: false,
  canCreate: null,
  error: '',
};
const text = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

export class AccountStore {
  private state: AccountState = OUT;
  private readonly listeners = new Set<() => void>();
  private savedName = '';

  constructor(
    readonly api: AccountApi,
    private readonly storage: Storage,
  ) {
    api.onSession((userId, s) => this.renewed(userId, s));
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
  private link(faceId: string, userId: string, session: AccountSession): void {
    this.storage.setItem(LINKS, JSON.stringify({ ...this.links(), [faceId]: { userId, session } }));
  }
  /** a renewed token replaces the old one in every face link of that account */
  private renewed(userId: string, session: AccountSession): void {
    for (const [faceId, v] of Object.entries(this.links()))
      if (v.userId === userId) this.link(faceId, userId, session);
  }

  setPanel(panel: Panel): void {
    if (this.state.status === 'busy') return;
    this.set({ panel, error: '', canCreate: null });
  }
  skip(): void {
    this.set({ status: 'guest', error: '' });
  }

  /** The person said "That's me". Opens the account of this face; while signing up, makes one if there is none. */
  async faceConfirmed(faceId: string): Promise<void> {
    const { status, panel } = this.state;
    if (status !== 'out' || (panel !== 'signup' && panel !== 'login') || !SAFE_ID.test(faceId))
      return;
    const link = Object.entries(this.links()).find(([id]) => id === faceId)?.[1];
    if (!link) {
      if (panel === 'signup') return this.create(faceId);
      this.set({ error: 'This face has no account on this computer yet.', canCreate: faceId });
      return;
    }
    this.set({ status: 'busy', error: '', canCreate: null });
    try {
      const r = await this.api.restore(link.session);
      this.link(faceId, r.userId, r.session);
      await this.enter(r.userId, false);
    } catch (e) {
      const gone = e instanceof SessionGone;
      this.set({
        status: 'out',
        error: gone
          ? 'The login saved for this face no longer works. You can make a new account.'
          : `Could not open your account: ${text(e)}`,
        canCreate: gone ? faceId : null,
      });
    }
  }

  /** a new account for this face */
  async create(faceId: string): Promise<void> {
    if (this.state.status !== 'out' || !SAFE_ID.test(faceId)) return;
    this.set({ status: 'busy', error: '', canCreate: null });
    try {
      const r = await this.api.create();
      this.link(faceId, r.userId, r.session); // first: without the link nobody could open the account again
      await this.enter(r.userId, true);
    } catch (e) {
      this.set({ status: 'out', error: `Could not make your account: ${text(e)}` });
    }
  }

  private async enter(userId: string, isNew: boolean): Promise<void> {
    const base = { ...OUT, status: 'in' as const, panel: 'done' as const, userId, isNew };
    try {
      const [name, settings, progress] = await Promise.all([
        this.api.loadName(userId),
        this.api.loadSettings(userId),
        this.api.loadProgress(userId),
      ]);
      this.savedName = name;
      this.set({ ...base, name, settings, progress, synced: true });
    } catch (e) {
      this.savedName = '';
      this.set({ ...base, error: `Your saved data could not be read: ${text(e)}` });
    }
  }

  setName(name: string): void {
    this.set({ name: name.slice(0, NAME_MAX) });
  }
  /** leave the gate; keeps the name if it changed */
  async finish(): Promise<void> {
    const { userId, name, status } = this.state;
    if (status !== 'in' || !userId) return;
    this.set({ panel: 'closed', error: '' });
    const clean = name.trim();
    if (clean && clean !== this.savedName) {
      this.savedName = clean;
      await this.save('name', () => this.api.saveName(userId, clean));
    }
  }

  /** Leaves the account on this page only. The login of the face stays valid (ending it would lose the account). */
  signOut(): void {
    this.savedName = '';
    this.set(OUT);
  }

  /** a failed save never stops the person: the app works offline */
  private async save(what: string, job: () => Promise<void>): Promise<void> {
    try {
      await job();
    } catch (e) {
      console.warn(`Account: could not save the ${what}: ${text(e)}`);
    }
  }
  async saveSettings(s: Record<string, unknown>): Promise<void> {
    const { userId, synced } = this.state;
    if (userId && synced) await this.save('settings', () => this.api.saveSettings(userId, s));
  }
  async saveProgress(p: Progress): Promise<void> {
    const { userId, synced } = this.state;
    if (userId && synced) await this.save('last screen', () => this.api.saveProgress(userId, p));
  }
}
