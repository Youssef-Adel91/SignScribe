import { ArLayer } from '../ar/ArLayer';
import { useVision } from '../vision/store';
import { LETTER } from '../recognition/letterController';
import { CamPill, CameraView } from '../ui/CameraView';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { CommandZone, SigningArea } from '../ui/CommandZone';
import { HandGlyph } from '../ui/HandGlyph';
import { Hint } from '../ui/HintBar';
import { HoldRing } from '../ui/HoldRing';
import { Message } from '../ui/Message';
import { BuilderBody } from '../ui/Builder';
import { Screen } from '../ui/Screen';
import { useAnnounceOnChange } from '../output/announcer';
import { useCtx } from '../state/MachineProvider';
import styles from './S07SpellRecognizing.module.css';
import { HandChip } from '../vision/bits';
import { Demo } from '../vision/bits';
import { useAlphabet } from '../ui/useAlphabet';
import { LiveLetterRing } from '../recognition/LiveLetterRing';
import { useStrings } from '../output/strings';
import { alphabetOfSetting, spokenLetterOf } from '../config/alphabet';

export default function S07SpellRecognizing() {
  const { hand, place, words, word, candidate, alphabet, face } = useCtx();
  const calm = face.calm.phase === 'active';
  const hold = useVision((s) => s.letters.tuning?.holdMs ?? LETTER.holdMs) + (calm ? 500 : 0);
  const { rtl, glyph } = useAlphabet();
  const strings = useStrings();
  const text = [...words, word].filter(Boolean).join(' ');
  const g = candidate ? glyph(candidate.letter) : null;
  const letter = g ? g.text : '';
  const caption = letter ? strings.looksLike(letter) : '';

  const cfg = alphabetOfSetting(alphabet);
  const spk = candidate ? spokenLetterOf(cfg, candidate.letter) : null;
  const spoken = spk
    ? spk.confirmed
      ? strings.looksLike(spk.text)
      : strings.looksLikeHoldStill
    : null;

  // a guess that changes quickly is spoken at most every 2 s
  useAnnounceOnChange(letter ? caption : null, { minGapMs: 2000, spoken });
  const guesses = candidate
    ? [
        { letter: candidate.letter, confidence: candidate.confidence },
        ...(calm ? [] : candidate.alternatives),
      ].map((g) => ({ ...g, key: g.letter, letter: glyph(g.letter).text }))
    : [];
  return (
    <Screen
      steps={['done', 'active', 'todo', 'todo']}
      chips={
        <>
          <Chip kind="gray">Context: {place}</Chip>
          <HandChip />
          <Chip kind="gray">Both hands up: Help</Chip>
        </>
      }
      hints={
        <>
          <Hint gesture="open" label="Space" />
          <Hint gesture="fist" label="Delete" />
          <Hint gesture="up" label="Done" />
          <Hint gesture="down" label="Cancel" />
        </>
      }
    >
      <BuilderBody
        title="Recognising a letter"
        camera={
          <CameraView label={`Camera preview. Recognising the letter ${letter}.`}>
            <CommandZone signingHand={hand} />
            <SigningArea signingHand={hand} />
            <Demo>
              <HandGlyph
                gesture="point"
                height="30.9cqw"
                stroke="var(--teal-soft)"
                dot="#fff"
                label="Your signing hand"
                className={styles.hand}
              />
              <div className={styles.ring}>
                {/* progress is a static design value until the dwell engine exists (Phase 2) */}
                <HoldRing progress={0.75} size="100%" label={`Hold to confirm ${letter}`}>
                  <span className={styles.letter}>{letter}</span>
                </HoldRing>
              </div>
            </Demo>
            <LiveLetterRing />
            <CamPill style={{ bottom: '11.3%', top: 'auto' }}>{caption}</CamPill>
            <ArLayer />
          </CameraView>
        }
        side={
          <>
            <Card title="Your message">
              <Message text={text} candidate={letter} caret rtl={rtl} />
            </Card>
            <Card title={calm ? 'Best guess' : 'Not right? Other guesses'}>
              <ul className={styles.guesses}>
                {guesses.map((g, i) => (
                  <li key={g.key} className={`${styles.guess} ${i === 0 ? styles.top : ''}`}>
                    <span className={styles.gl}>{g.letter}</span>
                    <span className={styles.gp}>{Math.round(g.confidence * 100)}%</span>
                    {i === 0 && <span className="sr-only"> (best guess)</span>}
                  </li>
                ))}
              </ul>
              <p className={styles.note}>Change your sign slightly and the guess updates.</p>
            </Card>
            <Card title="Confirm time">
              <div className={styles.time}>
                <p className={styles.big}>{Number((hold / 1000).toFixed(2))} s</p>
                <p className={styles.note}>
                  {calm
                    ? 'Calm mode gives you an extra half second.'
                    : 'Hold your sign steady until the ring fills.'}
                </p>
              </div>
            </Card>
          </>
        }
      />
    </Screen>
  );
}
