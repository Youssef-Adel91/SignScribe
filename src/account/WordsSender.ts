import type { AccountApi } from './api';
import {
  applyOp,
  emptyContent,
  parseContent,
  type ContentOp,
  type UserContent,
} from '../content/model';
import { BUILTINS, Refused, type Sender } from '../content/store';

/** keeps "My words" in the account: the whole list is one row, changed by the same rules as the local store */
export class AccountWordsSender implements Sender {
  constructor(
    private readonly api: AccountApi,
    private readonly accountId: string,
  ) {}

  private async current(): Promise<UserContent> {
    const raw = await this.api.loadWords(this.accountId);
    return raw ? parseContent(raw) : emptyContent();
  }
  async list(): Promise<UserContent> {
    return this.current();
  }
  async put(_userId: string, op: ContentOp): Promise<UserContent> {
    const r = applyOp(await this.current(), op, BUILTINS);
    if (!r.ok) throw new Refused(r.message);
    await this.api.saveWords(this.accountId, r.content);
    return r.content;
  }
}
