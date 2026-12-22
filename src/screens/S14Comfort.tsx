import { useEffect, type ReactNode } from 'react';
import { CameraOptions, CameraChoice } from '../vision/CameraOptions';
import { READ_ALOUD_ENGLISH_ONLY } from '../ui/readAloudNote';
import { Chip } from '../ui/Chip';
import { Hint } from '../ui/HintBar';
import { Screen } from '../ui/Screen';
import { Tile } from '../ui/Tile';
import { useCtx, useSend } from '../state/MachineProvider';
import {
  GAZE_AWAY_SECS,
  type Contrast,
  type DwellSetting,
  type GazeAwaySec,
  type TextSize,
} from '../state/machine';
import { useAnnounceOnChange } from '../output/announcer';
import { useHasArabicVoice } from '../output/speech';
import { useStrings } from '../output/strings';
import { HandChip } from '../vision/bits';
import { useVision } from '../vision/store';
import { GAZE, GAZE_STUDY } from '../gaze/store';
import common from './common.module.css';
import styles from './S14Comfort.module.css';

const TEXT: { key: TextSize; title: string; sub: string }[] = [
  { key: 'normal', title: 'Normal', sub: 'Default size' },
  { key: 'large', title: 'Large', sub: '25% bigger' },
  { key: 'xlarge', title: 'Extra large', sub: '50% bigger' },
];
const CONTRAST: { key: Contrast; title: string; sub: string }[] = [
  { key: 'standard', title: 'Standard', sub: 'Normal colours' },
  { key: 'high', title: 'High contrast', sub: 'Black on white' },
];
const DWELL: { key: DwellSetting; title: string; sub: string }[] = [
  { key: 'auto', title: 'Auto', sub: 'Adapts to you' },
  { key: 'slow', title: 'Slower', sub: 'Hold 1.2 s' },
  { key: 'normal', title: 'Normal', sub: 'Hold 0.8 s' },
  { key: 'fast', title: 'Faster', sub: 'Hold 0.6 s' },
];
const AR: { key: string; title: string; sub: string; ar: boolean }[] = [
  { key: 'off', title: 'Tag off', sub: 'Camera only' },
  { key: 'on', title: 'Tag on', sub: 'Word floats over hand' },
].map((o) => ({ ...o, ar: o.key === 'on' }));
/** the next "still there?" delay when the tile is chosen again: 4 -> 6 -> 10 -> 4 s */
const nextAwaySec = (s: GazeAwaySec): GazeAwaySec =>
  GAZE_AWAY_SECS[(GAZE_AWAY_SECS.indexOf(s) + 1) % GAZE_AWAY_SECS.length]!;
const VOICE: { key: string; title: string; sub: string; voice: boolean; feedback: boolean }[] = [
  { key: 'all', title: 'Read aloud', sub: 'Voice and ticks', voice: true, feedback: true },
  { key: 'sounds', title: 'Sounds only', sub: 'Ticks, no voice', voice: false, feedback: true },
  { key: 'off', title: 'Silent', sub: 'Text only', voice: false, feedback: false },
];

/** One setting: a titled card with its choices side by side (the cards sit in a 2 x 2 grid so the page never scrolls). */
function Group({
  id,
  title,
  children,
  wide = false,
}: {
  id: string;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section className={`${styles.group} ${wide ? styles.wide : ''}`} aria-labelledby={id}>
      <h2 className={styles.groupTitle} id={id}>
        {title}
      </h2>
      <ul className={styles.options} aria-labelledby={id}>
        {children}
      </ul>
    </section>
  );
}

/**
 * Screen 14 (no Figma frame): the comfort settings added in Phase 3. It sits right after 03 and uses
 * the same layout, hints and gestures, so it works like the screens before it.
 */
export default function S14Comfort() {
  const {
    textSize,
    contrast,
    dwell,
    voice,
    feedback,
    alphabet,
    ar,
    gazeHints,
    gazeAway,
    gazeAwaySec,
    gazeHighlight,
    gazeAdapt,
    gazePointer,
  } = useCtx();
  const { cameraPanel } = useCtx();
  const send = useSend();
  const strings = useStrings();
  const hasArVoice = useHasArabicVoice();
  const noArabicVoice = alphabet === 'arabic' && !hasArVoice;
  const holdMs = useVision((s) => s.ui?.dwell.ms ?? null);
  const live = holdMs !== null;

  // Fall back to sounds only if Arabic is active but no Arabic voice is installed
  useEffect(() => {
    if (noArabicVoice && voice) {
      send({ type: 'CHOOSE_OUTPUT', voice: false, feedback: true });
    }
  }, [noArabicVoice, voice, send]);

  useAnnounceOnChange(
    cameraPanel
      ? 'Local camera sharing. Point and hold to choose. Thumbs down to return.'
      : dwell === 'auto' && live
        ? strings.comfortAnnounceLive((holdMs / 1000).toFixed(1))
        : strings.comfortAnnounceStatic,
  );
  if (cameraPanel) return <CameraOptions />;
  return (
    <Screen
      steps={['active', 'todo', 'todo', 'todo']}
      chips={
        <>
          <Chip kind="green">Camera on</Chip>
          <HandChip />
          <Chip kind="gray">Both hands up: Help</Chip>
        </>
      }
      hints={
        <>
          <Hint gesture="point" label="Point and hold: choose" suggested />
          <Hint gesture="up" label="Continue" />
          <Hint gesture="down" label="Back" />
        </>
      }
    >
      <div className={`${common.center} ${styles.page}`}>
        <header className={styles.head}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Make it comfortable</h1>
            <CameraChoice />
          </div>
          <p className={styles.lede}>
            Changes apply straight away. Automatic hold time starts at 0.8 s and adjusts to you
            {live ? ` (now ${(holdMs / 1000).toFixed(1)} s)` : ''}.
          </p>
        </header>

        <div className={styles.grid}>
          <Group id="q-text" title="Text size">
            {TEXT.map((o) => (
              <Tile
                key={o.key}
                size="xs"
                selected={textSize === o.key}
                title={o.title}
                sub={o.sub}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_TEXT_SIZE', textSize: o.key }}
              />
            ))}
          </Group>

          <Group id="q-contrast" title="Colours">
            {CONTRAST.map((o) => (
              <Tile
                key={o.key}
                size="xs"
                selected={contrast === o.key}
                title={o.title}
                sub={o.sub}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_CONTRAST', contrast: o.key }}
              />
            ))}
          </Group>

          <Group id="q-dwell" title="Hold time to choose">
            {DWELL.map((o) => (
              <Tile
                key={o.key}
                size="xs"
                selected={dwell === o.key}
                title={o.title}
                sub={o.sub}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_DWELL', dwell: o.key }}
              />
            ))}
          </Group>

          <Group id="q-voice" title="Speech and sounds">
            {VOICE.map((o) => {
              const isAll = o.key === 'all';
              const disabled = isAll && noArabicVoice;
              return (
                <Tile
                  key={o.key}
                  size="xs"
                  selected={o.voice === voice && o.feedback === feedback}
                  title={o.title}
                  sub={disabled ? 'No Arabic voice' : o.sub}
                  className={styles.opt}
                  dwell={{
                    type: 'CHOOSE_OUTPUT',
                    voice: disabled ? false : o.voice,
                    feedback: disabled ? true : o.feedback,
                  }}
                />
              );
            })}
          </Group>

          <Group id="q-ar" title="Word tag on the camera (AR)">
            {AR.map((o) => (
              <Tile
                key={o.key}
                size="xs"
                selected={ar === o.ar}
                title={o.title}
                sub={o.sub}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_AR', ar: o.ar }}
              />
            ))}
          </Group>
          {GAZE && !GAZE_STUDY && (
            <Group id="q-gaze" title="Eye helpers (experimental, each one on or off)" wide>
              <Tile
                size="xs"
                selected={gazeHints}
                title="Outline"
                sub={gazeHints ? 'On: button you look at' : 'Off'}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_GAZE', gazeHints: !gazeHints }}
              />
              <Tile
                size="xs"
                selected={gazeAway}
                title="Still there?"
                sub={gazeAway ? `On: after ${gazeAwaySec} s away` : 'Off'}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_GAZE', gazeAway: !gazeAway }}
              />
              <Tile
                size="xs"
                selected={false}
                title={`Wait ${gazeAwaySec} s`}
                sub={`Next: ${nextAwaySec(gazeAwaySec)} s`}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_GAZE', gazeAwaySec: nextAwaySec(gazeAwaySec) }}
              />
              <Tile
                size="xs"
                selected={gazeHighlight}
                title="Where I look"
                sub={gazeHighlight ? 'On: lights it up' : 'Off'}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_GAZE', gazeHighlight: !gazeHighlight }}
              />
              <Tile
                size="xs"
                selected={gazeAdapt}
                title="Adapt layout"
                sub={gazeAdapt ? 'On: when you come back' : 'Off: forgets it'}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_GAZE', gazeAdapt: !gazeAdapt }}
              />
              <Tile
                size="xs"
                selected={gazePointer}
                title="Eye pointer"
                sub={gazePointer ? 'On: look 1.5 s' : 'Off'}
                className={styles.opt}
                dwell={{ type: 'CHOOSE_GAZE', gazePointer: !gazePointer }}
              />
            </Group>
          )}
        </div>
        {alphabet === 'arabic' && noArabicVoice && (
          <p className={styles.note} data-testid="read-aloud-note">
            {strings.noArabicVoiceNotice} {READ_ALOUD_ENGLISH_ONLY}
          </p>
        )}
      </div>
    </Screen>
  );
}
