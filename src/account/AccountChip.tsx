import { useSyncExternalStore } from 'react';
import type { ShareStatus } from '../state/machine';
import { Chip } from '../ui/Chip';
import { useCtx, useScreenNumber } from '../state/MachineProvider';
import { accountStore } from './instance';
import { seenNow, type Seen } from './watcher';

const NOTE: Record<Seen, string> = {
  me: '',
  other: ' · another person',
  unknown: ' · face not recognised',
  nobody: ' · no face seen',
  several: ' · more than one face',
  offline: ' · face tool not answering',
  failed: ' · face tool error, see its window',
};
/** the link itself is down: say which program to start (docs/ACCOUNT.md) */
const LINK: Partial<Record<ShareStatus, string>> = {
  waiting: ' · start the face tool',
  offline: ' · start the server',
  noCamera: ' · camera unavailable',
};

/** Whose account is open, and what the camera sees when that is not this person */
export function AccountChip() {
  const { account, face, sharing, shareStatus, word, words, sentence } = useCtx();
  const screen = useScreenNumber();
  const store = accountStore();
  const { userId } = useSyncExternalStore(store.subscribe, store.get);
  const seen = seenNow(face, userId, (id) => store.accountOf(id));
  const other = seen === 'other' || seen === 'unknown';
  const writing = Boolean(word) || words.length > 0 || Boolean(sentence);
  return (
    <Chip kind={sharing && other ? 'amber' : 'green'}>
      {account || 'My account'}
      {sharing ? (LINK[shareStatus] ?? NOTE[seen]) : ' · not watching'}
      {/* only a guess, and not on the screens another person reads */}
      {sharing && seen === 'me' && face.guess && screen !== 11 && screen !== 12
        ? ` · camera guess: ${face.guess}`
        : ''}
      {sharing && other && writing ? ', after this message' : ''}
    </Chip>
  );
}
