import { CamPill, CameraView } from '../ui/CameraView';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { HandGlyph } from '../ui/HandGlyph';
import { Hint } from '../ui/HintBar';
import { Icon } from '../ui/Icon';
import { InfoList, InfoRow } from '../ui/InfoRow';
import { Screen } from '../ui/Screen';
import { useAnnounceOnChange } from '../output/announcer';
import { textDir, useAlphabet } from '../ui/useAlphabet';
import { useCtx } from '../state/MachineProvider';
import styles from './S11ReviewSentence.module.css';
import { HandChip } from '../vision/bits';
import type { ReactNode } from 'react';
import type { Ev } from '../state/machine';
import { CommandRing, Demo } from '../vision/bits';
import { useDwellTarget } from '../vision/targets';
import { useStrings } from '../output/strings';
import { SaveWordsButton } from '../content/WordsScreen';

/** One of the two answer buttons: chosen by point-and-hold, like thumbs up / thumbs down. */
function Action({
  className,
  event,
  children,
}: {
  className: string;
  event: Ev;
  children: ReactNode;
}) {
  const ref = useDwellTarget(event);
  return (
    <li ref={ref} className={className}>
      {children}
    </li>
  );
}

/** "add more": back to picture cards or spelling with the words kept, chosen by point-and-hold */
function AddMore() {
  const cards = useDwellTarget({ type: 'CHOOSE_METHOD', method: 'card' });
  const spell = useDwellTarget({ type: 'CHOOSE_METHOD', method: 'spell' });
  return (
    <ul className={styles.more} aria-label="Add more words">
      <li ref={cards} className={styles.moreItem}>
        <Icon name="doc" size="var(--s-24)" />
        Add a card
      </li>
      <li ref={spell} className={styles.moreItem}>
        <Icon name="hand" size="var(--s-24)" />
        Spell more
      </li>
    </ul>
  );
}

export default function S11ReviewSentence() {
  const { place, words, sentence, sentenceSource } = useCtx();
  const { rtl } = useAlphabet();
  const strings = useStrings();
  useAnnounceOnChange(sentence ? strings.reviewSentenceAnnounce(sentence) : null);
  return (
    <Screen
      steps={['done', 'done', 'active', 'todo']}
      chips={
        <>
          <Chip kind="gray">Context: {place}</Chip>
          <HandChip />
          <Chip kind="gray">Both hands up: Help</Chip>
        </>
      }
      hints={
        <>
          <Hint gesture="up" label="Use it" suggested />
          <Hint gesture="down" label="Try another" />
          <Hint gesture="fist" label="Delete last word" />
          <Hint gesture="point" label="Point and hold: add more" />
        </>
      }
    >
      <div className={styles.body}>
        <div className={styles.main}>
          <h1 className="sr-only">Review your sentence</h1>
          <section aria-label="Your words" className={styles.words}>
            <h2 className={styles.label}>YOUR WORDS</h2>
            <ul className={styles.chips}>
              {words.map((w, i) => (
                <li key={`${w}-${i}`} className={styles.chip}>
                  {i === words.length - 1 && words.length > 1 && (
                    <Icon name="doc" size="var(--s-24)" />
                  )}
                  <span {...textDir(rtl)}>{w}</span>
                </li>
              ))}
            </ul>
            <ul className={styles.more} aria-label="Keep these words for this place">
              <SaveWordsButton words={words} className={styles.moreItem} />
            </ul>
          </section>
          <Icon name="arrow" size="var(--s-40)" strokeWidth={3} className={styles.arrow} />
          <section aria-label="Suggested sentence" className={styles.suggest}>
            <p className={styles.kicker}>
              <Icon name="sparkle" size="var(--s-24)" />
              SUGGESTED SENTENCE
              <span className={styles.style}>{place} style</span>
            </p>
            <p className={styles.sentence} data-source={sentenceSource} {...textDir(rtl)}>
              {sentence}
            </p>
            <p className={styles.source} data-testid="sentence-source">
              {rtl
                ? sentenceSource === 'server'
                  ? 'Written by the language model. The app checked length and characters, and that your words are in it. It cannot check Arabic helper words yet.'
                  : 'Your words, as you spelt them. Arabic sentence rules are not built yet.'
                : sentenceSource === 'server'
                  ? 'Written by the language model. The app checked it: only your words and small helper words.'
                  : 'Written by simple rules from your words.'}
            </p>
            <p className={styles.safe}>
              <Icon name="shield" size="var(--s-24)" />
              Nothing is shown to the other person until you say yes.
            </p>
            <ul className={styles.actions}>
              <Action className={`${styles.action} ${styles.yes}`} event={{ type: 'YES' }}>
                <HandGlyph
                  gesture="up"
                  height="max(40px, calc(var(--u) * 52))"
                  stroke="#fff"
                  label=""
                />
                Yes, use it
              </Action>
              <Action className={`${styles.action} ${styles.no}`} event={{ type: 'NO' }}>
                <HandGlyph
                  gesture="down"
                  height="max(40px, calc(var(--u) * 52))"
                  stroke="currentColor"
                  label=""
                />
                Try another
              </Action>
            </ul>
          </section>
        </div>
        <div className={styles.side}>
          <div className={styles.cam}>
            <CameraView label="Camera preview. Thumbs up uses the sentence, thumbs down tries another.">
              <Demo>
                <HandGlyph
                  gesture="up"
                  height="22cqw"
                  stroke="var(--teal-soft)"
                  dot="#fff"
                  label="Thumbs up detected"
                  className={styles.hand}
                />
              </Demo>
              <div className={styles.ring}>
                <CommandRing label="up" fallback={0.75} />
              </div>
              <CamPill style={{ left: '50%', bottom: '4%', top: 'auto' }}>
                Thumbs up = use it
              </CamPill>
            </CameraView>
          </div>
          <Card title="HOW TO ANSWER">
            <div className={styles.info}>
              <InfoList>
                <InfoRow icon="hand">Thumbs up: use this sentence.</InfoRow>
                <InfoRow icon="refresh">Thumbs down: try another wording.</InfoRow>
                <InfoRow icon="doc">Need to add more? Point and hold:</InfoRow>
              </InfoList>
            </div>
            <AddMore />
          </Card>
        </div>
      </div>
    </Screen>
  );
}
