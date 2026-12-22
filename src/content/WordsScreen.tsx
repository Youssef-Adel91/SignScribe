import type { ReactNode } from 'react';
import { Chip } from '../ui/Chip';
import { Hint } from '../ui/HintBar';
import { Icon, type IconName } from '../ui/Icon';
import { Screen } from '../ui/Screen';
import { useAnnounceOnChange } from '../output/announcer';
import { useCtx } from '../state/MachineProvider';
import type { Ev } from '../state/machine';
import { useDwellTarget } from '../vision/targets';
import type { ContentAction } from './actions';
import { useContent, usePlaceWords } from './store';
import styles from './WordsScreen.module.css';

const act = (action: ContentAction): Ev => ({ type: 'CONTENT', action });

/** a small point-and-hold button (no click handler: the app is driven by the hand) */
function Target({
  event,
  className = '',
  children,
  label,
}: {
  event: Ev;
  className?: string;
  children: ReactNode;
  label: string;
}) {
  const ref = useDwellTarget(event);
  return (
    <li ref={ref} className={`${styles.btn} ${className}`} aria-label={label}>
      {children}
    </li>
  );
}

/**
 * "My words" (Phase IV, content by context): the words and picture cards of the current place, for this person.
 * Everything is point and hold: hide or show a built-in word, move a word up, delete one of your own words (asks
 * first), undo the last change. New words are spelt in the normal letter flow and saved from the review screen
 * ("Save my words"). Thumbs up or thumbs down closes the panel.
 */
export function WordsScreen() {
  const { place, detected } = useCtx();
  const words = usePlaceWords(place, true);
  const { askingDelete, undo, message, online } = useContent();
  const asking = askingDelete ? words.find((w) => w.key === askingDelete) : undefined;
  useAnnounceOnChange(asking ? `Delete ${asking.word}? Hold yes, delete, or keep it.` : null);
  const who = detected?.userId ?? 'guest';
  return (
    <Screen
      steps={['active', 'todo', 'todo', 'todo']}
      chips={
        <>
          <Chip kind="gray">Context: {place}</Chip>
          <Chip kind="gray">User: {who}</Chip>
          <Chip kind={online ? 'green' : 'gray'}>
            {online ? 'Saved on the server' : 'Saved on this computer'}
          </Chip>
        </>
      }
      hints={
        <>
          <Hint gesture="point" label="Point and hold: change" suggested />
          <Hint gesture="up" label="Done" />
          <Hint gesture="down" label="Done" />
        </>
      }
    >
      <div className={styles.page}>
        <header className={styles.head}>
          <h1 className={styles.title}>My words for {place}</h1>
          <p className={styles.lede}>
            These words and picture cards appear when you are in {place}. Spell a new word, then
            choose "Save my words" on the review screen.
          </p>
        </header>
        {asking ? (
          <section className={styles.confirm} aria-label="Confirm delete">
            <p className={styles.confirmText}>
              Delete "{asking.word}"? You can undo it afterwards.
            </p>
            <ul className={styles.confirmRow}>
              <Target
                event={act({ kind: 'confirmDelete' })}
                className={styles.danger}
                label={`Yes, delete ${asking.word}`}
              >
                <Icon name="warn" size="var(--s-24)" /> Yes, delete
              </Target>
              <Target event={act({ kind: 'cancelDelete' })} className={styles.keep} label="Keep it">
                <Icon name="check" size="var(--s-24)" /> Keep it
              </Target>
            </ul>
          </section>
        ) : (
          <ul className={styles.grid} aria-label={`Words for ${place}`}>
            {words.map((w, i) => (
              <li
                key={w.key}
                className={`${styles.word} ${w.hidden ? styles.hidden : ''}`}
                data-testid="my-word"
              >
                <span className={styles.wordMain}>
                  <Icon name={w.icon as IconName} size="var(--s-28)" />
                  <span className={styles.wordText}>{w.word}</span>
                  <span className={styles.tag}>
                    {w.builtin ? (w.hidden ? 'hidden' : 'built-in') : 'mine'}
                  </span>
                </span>
                <ul className={styles.actions}>
                  {w.builtin ? (
                    <Target
                      event={act({ kind: 'toggleHide', key: w.key })}
                      label={w.hidden ? `Show ${w.word}` : `Hide ${w.word}`}
                    >
                      {w.hidden ? 'Show' : 'Hide'}
                    </Target>
                  ) : (
                    <Target
                      event={act({ kind: 'askDelete', key: w.key })}
                      label={`Delete ${w.word}`}
                    >
                      Delete
                    </Target>
                  )}
                  {i > 0 && (
                    <Target event={act({ kind: 'moveUp', key: w.key })} label={`Move ${w.word} up`}>
                      Up
                    </Target>
                  )}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <footer className={styles.foot}>
          <p className={styles.status} role="status">
            {message}
          </p>
          <ul className={styles.footRow}>
            {undo && !asking && (
              <Target event={act({ kind: 'undo' })} label={`Undo: ${undo.label}`}>
                <Icon name="refresh" size="var(--s-22)" /> Undo
              </Target>
            )}
            <Target event={{ type: 'WORDS_CLOSE' }} className={styles.keep} label="Close my words">
              <Icon name="check" size="var(--s-22)" /> Done
            </Target>
          </ul>
        </footer>
      </div>
    </Screen>
  );
}

/** the entry on screen 04 (and the review screen): point and hold opens "My words" */
export function MyWordsButton({ className = '' }: { className?: string }) {
  const ref = useDwellTarget({ type: 'WORDS_OPEN' });
  return (
    <li ref={ref} className={`${styles.entry} ${className}`} data-testid="open-my-words">
      <Icon name="doc" size="var(--s-22)" />
      My words
    </li>
  );
}

/** on the review screen: adds the message's words to this place's list (they were spelt with the letter flow) */
export function SaveWordsButton({
  words,
  className = '',
}: {
  words: string[];
  className?: string;
}) {
  const ref = useDwellTarget(
    words.length ? { type: 'CONTENT', action: { kind: 'saveWords', words } } : null,
  );
  return (
    <li ref={ref} className={`${styles.entry} ${className}`} data-testid="save-my-words">
      <Icon name="check" size="var(--s-22)" />
      Save my words
    </li>
  );
}
