import { useEffect, useRef, useState } from 'react';
import { AnnouncerProvider } from '../output/announcer';
import { MachineProvider, useSend } from '../state/MachineProvider';
import { PATH_TO_SCREEN } from '../state/paths';
import { DevPanel } from '../dev/DevPanel';
import { VisionDebug } from '../dev/VisionDebug';
import { CardTracksDebug, TRACKS_PANEL } from '../dev/CardTracksDebug';
import { ContextBridge } from '../nlp/ContextBridge';
import { RemoteLetterCard } from '../nlp/RemoteLetterCard';
import { ActionNotice } from '../nlp/ActionNotice';
import { SentenceBridge } from '../nlp/SentenceBridge';
import { WordBridge } from '../nlp/WordBridge';
import { WsSentenceClient, resolveSentenceUrl } from '../nlp/sentenceClient';
import { PerfPanel } from '../perf/PerfPanel';
import { CardSheet } from '../cards/CardSheet';
import { CardNotice } from '../cards/CardNotice';
import { LetterNotice } from '../recognition/LetterNotice';
import { ContextNotice } from '../vision/ContextNotice';
import { PointerOverlay } from '../vision/PointerOverlay';
import { StatusBanner } from '../vision/StatusBanner';
import { FrameBridge } from '../vision/FrameBridge';
import { VisionProvider } from '../vision/VisionProvider';
import { LETTER_DEBUG } from '../vision/store';
import { ScreenHost } from './ScreenHost';
import { CollectPanel } from '../collect/CollectPanel';
import { LetterDebug } from '../dev/LetterDebug';
import { WozPanel } from '../dev/WozPanel';
import { ObjectActionsPanel } from '../dev/ObjectActionsPanel';
import { BodyActions } from '../actions/BodyActions';
import { ActionsPage } from '../actions/ActionsPage';
import { StudyPanel } from '../study/StudyPanel';
import { StudyProvider } from '../study/StudyProvider';
import { AccountBridge } from '../account/AccountBridge';
import { ACCOUNTS_ENABLED } from '../account/instance';
import { ContentBridge } from '../content/ContentBridge';
import { ContentEditor } from '../content/ContentEditor';
import { GazeProvider } from '../gaze/GazeProvider';
import {
  AdaptNote,
  AskZoom,
  AwayNote,
  CalibrationDots,
  GazeAdapt,
  GazeCursor,
  GazePanel,
  GazeShortcut,
  OftenMarks,
  GazeSpot,
  HeatLayer,
} from '../gaze/GazeUI';
import { GAZE } from '../gaze/store';

const params = new URLSearchParams(window.location.search);
/** Developer simulator. Without ?dev=1 there is no mouse or keyboard navigation at all. */
export const DEV = params.get('dev') === '1';
/** Comparison study console (facilitator). Independent of ?dev=1. */
export const STUDY = params.get('study') === '1';
/** Data collection mode for the letter recogniser (researcher tool). */
export const COLLECT = params.get('collect') === '1';
/** Wizard-of-Oz letter entry for studies before a letter model exists. */
export const WOZ = params.get('woz') === '1';
/** Printable sheet of the picture cards. */
export const CARD_SHEET = params.get('cards') === 'print';
/** Performance recording panel (measures fps, model time and stalls on the real camera). */
export const PERF = params.get('perf') === '1';
/** Recorder and live counter for picture-card movements (object actions, researcher tool). */
export const OBJECTS = params.get('objects') === '1';
/** Guided recorder and live test for the body actions wave, hand on chest, raise hand (researcher tool). */
export const BODY_ACTIONS = params.get('actions') === '1';
/** A wave opens help, recognised by the app itself with the recordings of ?actions=1. */
export const BODY = params.get('body') === '1' && !STUDY && !COLLECT;
/** Facilitator editor for the words of every place and user (keyboard and mouse). */
export const CONTENT_EDITOR = params.get('content') === '1';
/**
 * Sentence server (Phase 6). Off unless an address is given: the build's VITE_SENTENCE_URL, or `?server=ws://localhost:8787`
 * for development. The comparison study always uses the offline rules so both methods get the same sentences.
 */
const SENTENCE_URL = STUDY
  ? null
  : resolveSentenceUrl(
      window.location.search,
      import.meta.env.VITE_SENTENCE_URL as string | undefined,
    );
const sentenceClient = SENTENCE_URL ? new WsSentenceClient(SENTENCE_URL) : null;

function initialScreen(): number {
  if (!DEV) return 1;
  const n = Number(window.location.hash.replace('#', ''));
  return n >= 1 && n <= 14 ? n : 1;
}

/** Replays the event path to a screen on mount (dev only). */
function Replay({ screen }: { screen: number }) {
  const send = useSend();
  // React's StrictMode runs effects twice in `npm run dev`; a second replay sent the last event again (on #14 the
  // second YES went on to screen 04). The ref survives StrictMode's re-run, so the path is sent once per mount.
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    for (const e of PATH_TO_SCREEN[screen] ?? []) send(e);
  }, [screen, send]);
  return null;
}

function Body() {
  const [boot, setBoot] = useState({ key: 0, screen: initialScreen() });
  // only the camera and this page: the screens of the app would react to the same movements
  if (BODY_ACTIONS)
    return (
      <MachineProvider>
        <ActionsPage />
        <VisionProvider />
        <StatusBanner />
      </MachineProvider>
    );
  return (
    <>
      <MachineProvider key={boot.key}>
        {DEV && <Replay screen={boot.screen} />}
        {STUDY && <StudyPanel />}
        {COLLECT && <CollectPanel />}
        {WOZ && <WozPanel />}
        {OBJECTS && <ObjectActionsPanel />}
        {PERF && <PerfPanel />}
        {sentenceClient && <SentenceBridge client={sentenceClient} />}
        {SENTENCE_URL && !COLLECT && <ContextBridge url={SENTENCE_URL} />}
        {SENTENCE_URL && !COLLECT && <RemoteLetterCard />}
        {SENTENCE_URL && !COLLECT && <WordBridge url={SENTENCE_URL} />}
        {(SENTENCE_URL || BODY) && !COLLECT && <ActionNotice />}
        {BODY && <BodyActions />}
        {CARD_SHEET && <CardSheet />}
        {!STUDY && <ContentBridge url={SENTENCE_URL} />}
        {ACCOUNTS_ENABLED && <AccountBridge />}
        {CONTENT_EDITOR && <ContentEditor />}
        <ScreenHost />
        <VisionProvider />
        {GAZE && <GazeProvider />}
        {GAZE && <HeatLayer />}
        {GAZE && <AwayNote />}
        {GAZE && <GazeSpot />}
        {GAZE && <AskZoom />}
        {GAZE && <GazeCursor />}
        {GAZE && <GazeAdapt />}
        {GAZE && <GazeShortcut />}
        {GAZE && <OftenMarks />}
        {GAZE && <AdaptNote />}
        {GAZE && <CalibrationDots />}
        {GAZE && !STUDY && <GazePanel />}
        {!STUDY && !COLLECT && <FrameBridge />}
        <PointerOverlay />
        <StatusBanner />
        <ContextNotice />
        <LetterNotice />
        <CardNotice />
        {DEV && <DevPanel goTo={(screen) => setBoot((b) => ({ key: b.key + 1, screen }))} />}
        {DEV && <VisionDebug />}
        {DEV && TRACKS_PANEL && <CardTracksDebug />}
        {LETTER_DEBUG && <LetterDebug />}
      </MachineProvider>
    </>
  );
}

export function App() {
  return (
    <AnnouncerProvider>
      <StudyProvider enabled={STUDY}>
        <Body />
      </StudyProvider>
    </AnnouncerProvider>
  );
}
