import type { ContentAction } from '../content/actions';
import { and, assign, raise, setup } from 'xstate';
import { alphabetOfSetting, dropLastGlyph, glyphOf } from '../config/alphabet';
import { closestMatch, isKnownWord } from '../nlp/dictionary';
import { offlineSentence } from '../nlp/sentence';
import { validateSentence } from '../nlp/validate';
import {
  FACE_OFF,
  configure,
  miss,
  receive,
  respond,
  unavailable,
  type FaceChoice,
  type FaceState,
  watchFace,
} from '../face/state';
import type { FacePush } from '../nlp/protocol';
import type { Place } from '../nlp/words';

/* ---------- types ---------- */

export type Hand = 'left' | 'right';
export type Alphabet = 'arabic' | 'english' | 'more';
export type TextSize = 'normal' | 'large' | 'xlarge';
export type Contrast = 'standard' | 'high';
/**
 * Part of the person's profile (screen 03, or the Bluetooth device list): it decides the page colours.
 * male = blue and green pages, female = pink pages, unset = the standard teal pages. Nothing else depends on it.
 */
export type Gender = 'unset' | 'male' | 'female';
export type Theme = 'standard' | 'blue' | 'pink';
/** the page colours of a profile; under high contrast the page stays black on white and only the accents follow the profile (see tokens.css) */
export const themeOf = (g: Gender): Theme =>
  g === 'male' ? 'blue' : g === 'female' ? 'pink' : 'standard';
/** auto = adaptive hold time; the others are fixed (slow 1.2 s, normal 0.8 s, fast 0.6 s) */
export type DwellSetting = 'auto' | 'slow' | 'normal' | 'fast';
export type Method = 'spell' | 'card';
/** 'words' = the "My words" panel (content by context, src/content/WordsScreen.tsx) */
export type Overlay = 'none' | 'handLost' | 'help' | 'words';

/** Alphabets that currently have a label set + model. Others are shown as "Coming soon". */
export const AVAILABLE_ALPHABETS: readonly Alphabet[] = ['english', 'arabic'];

export interface Candidate {
  letter: string;
  confidence: number; // 0..1
  alternatives: { letter: string; confidence: number }[];
}

export interface CardCandidate {
  word: string;
  confidence: number; // 0..1
  trackId: number;
}

export interface Suggestion {
  original: string;
  match: string;
}

export interface Settings {
  hand: Hand;
  alphabet: Alphabet;
  textSize: TextSize;
  contrast: Contrast;
  dwell: DwellSetting;
  /** read screens, tips and the finished sentence aloud (speech synthesis) */
  voice: boolean;
  /** one short sound and one short vibration for each letter that is written (never per frame); false = none */
  feedback: boolean;
  /** the profile choice that sets the page colours (themeOf) */
  gender: Gender;
  /** AR word tag on the camera picture (docs/AR.md); off by default, some people find it distracting */
  ar: boolean;
  /** Phase IV, only used with ?gaze=1: show a stronger outline on the button the eyes rest on (feedback only, never chooses) */
  gazeHints: boolean;
  /** Phase IV, only used with ?gaze=1: offer a calm "still there?" note when the eyes stay off the screen while spelling */
  gazeAway: boolean;
  /** Phase IV, ?gaze=1: seconds the eyes must stay off the screen before the "still there?" note */
  gazeAwaySec: GazeAwaySec;
  /** Phase IV, ?gaze=1: now and then light up the part of the screen the eyes rest on most (live heatmap highlight) */
  gazeHighlight: boolean;
  /** Phase IV, ?gaze=1: remember which buttons the eyes rest on (per screen, in this browser) and make those easier to
   * choose the next time the app is opened. Switching it off forgets what was remembered. */
  gazeAdapt: boolean;
  /** Phase IV, ?gaze=1: show a small dot where the eyes are estimated to be (after a calibration) */
  gazeCursor: boolean;
  /** Phase IV, ?gaze=1: choose with the eyes, by resting on a button until the ring fills (longer than the hand's hold;
   * the hand wins whenever it points) */
  gazePointer: boolean;
}

export const GAZE_AWAY_SECS = [4, 6, 10] as const;
export type GazeAwaySec = (typeof GAZE_AWAY_SECS)[number];

/** Who and where the Bluetooth scanner says is near (pushed by the sentence server). Null parts = not known. */
export interface Detected {
  userId: string | null;
  place: Place | null;
  /** the device is simulated (scan.py --fake): the screen says so */
  demo: boolean;
}
export const detectedKey = (d: Pick<Detected, 'userId' | 'place'>): string =>
  `${d.userId ?? '-'}|${d.place ?? '-'}`;

export type ShareStatus = 'connecting' | 'live' | 'offline' | 'waiting' | 'noCamera';

export interface Ctx extends Settings {
  /** Local session only, never persisted in settings or a person's profile. */
  face: FaceState;
  cameraPanel: boolean;
  /** the sign up / log in gate is open on screen 01 */
  accountGate: boolean;
  /** name of the account in use, '' if it has none; null = no account. Its settings are never kept as this computer's own */
  account: string | null;
  sharing: boolean;
  shareStatus: ShareStatus;
  place: Place;
  method: Method;
  /** letters of the word being spelt */
  word: string;
  /** finished words (spelt or from picture cards) */
  words: string[];
  candidate: Candidate | null;
  suggestion: Suggestion | null;
  /** picture card currently held in front of the camera, not yet added */
  cardCandidate: CardCandidate | null;
  /** the word an object action (shake) took back, so it can be put back with undo; null = nothing to undo */
  removedWord: string | null;
  /** where to go once a word suggestion is resolved */
  afterWord: 'spell' | 'review';
  sentence: string;
  sentenceAttempt: number;
  sentenceConfirmed: boolean;
  /** who wrote the sentence on screen: the offline rules, or the sentence server (checked by the safety rule) */
  sentenceSource: 'offline' | 'server';
  overlay: Overlay;
  /** overlay to return to when help closes */
  overlayBefore: Overlay;
  /** from Bluetooth, null when nothing is detected (the app then works as it always did) */
  detected: Detected | null;
  /** the person said "ignore" to this detection (key of userId|place): it is not applied again until something else is detected */
  detectedIgnored: string | null;
  /** the person chose the place themselves: a detection never changes it */
  placeChosen: boolean;
  /** place and settings as they were before a detection changed them, so "ignore" can put them back */
  beforeDetect: { place: Place; settings: Settings } | null;
  /**
   * A place detected after the message started (screens 06/07, 09, 10, 11). It is never applied silently: the chip
   * asks, and the person accepts (CONTEXT_SWITCH_ACCEPT) or refuses (CONTEXT_SWITCH_REFUSE). docs/CONTEXT_SERVICE.md
   */
  pendingPlace: Place | null;
  /** a place the person refused while this message is being built: not asked again until something else is detected */
  refusedPlace: Place | null;
  /** the place before an accepted switch, so the person can switch back (CONTEXT_SWITCH_UNDO) */
  switchedFrom: Place | null;
}

export type Ev =
  | { type: 'FACE_OPTION'; choice: FaceChoice }
  | { type: 'FACE_PUSH'; push: FacePush; now: number; holding: boolean }
  | { type: 'FACE_UNAVAILABLE' }
  | { type: 'FACE_MISS' }
  | { type: 'FACE_CONFIRM'; userId: string }
  | { type: 'FACE_REJECT' }
  | { type: 'FACE_IGNORE' }
  | { type: 'CALM'; accept: boolean }
  | { type: 'CAMERA_PANEL' }
  | { type: 'START_SHARING' }
  | { type: 'STOP_SHARING' }
  | { type: 'SHARE_STATUS'; status: ShareStatus }
  | { type: 'WAKE' }
  | { type: 'CHECKS_PASSED' }
  | { type: 'CHOOSE_HAND'; hand: Hand }
  | { type: 'CHOOSE_ALPHABET'; alphabet: Alphabet }
  | { type: 'CHOOSE_TEXT_SIZE'; textSize: TextSize }
  | { type: 'CHOOSE_CONTRAST'; contrast: Contrast }
  | { type: 'CHOOSE_GENDER'; gender: Gender }
  | { type: 'CHOOSE_DWELL'; dwell: DwellSetting }
  | { type: 'CHOOSE_VOICE'; voice: boolean }
  | { type: 'CHOOSE_OUTPUT'; voice: boolean; feedback: boolean }
  | { type: 'CHOOSE_AR'; ar: boolean }
  | {
      type: 'CHOOSE_GAZE';
      gazeHints?: boolean;
      gazeAway?: boolean;
      gazeAwaySec?: GazeAwaySec;
      gazeHighlight?: boolean;
      gazeAdapt?: boolean;
      gazeCursor?: boolean;
      gazePointer?: boolean;
    }
  | { type: 'CHOOSE_CONTEXT'; place: Place }
  | { type: 'CHOOSE_METHOD'; method: Method }
  | { type: 'LETTER_CANDIDATE'; candidate: Candidate }
  | { type: 'CANDIDATE_LOST' }
  | { type: 'LETTER_CONFIRMED'; letter: string }
  | { type: 'SPACE' }
  /** a letter from outside the camera pipeline (the dollarpy client), chosen by the person by pointing at it */
  | { type: 'LETTER_ADD'; letter: string }
  | { type: 'DELETE' }
  | { type: 'WORD_ACCEPT' }
  | { type: 'WORD_REJECT' }
  | { type: 'CARD_CANDIDATE'; candidate: CardCandidate }
  | { type: 'CARD_LOST' }
  | { type: 'CARD_ADDED'; word: string }
  /** object actions (src/cards/trackActions.ts): circle = add the held card now, shake = take the last word back, undo */
  | { type: 'CARD_CONFIRM' }
  | { type: 'CARD_REMOVE_LAST' }
  | { type: 'CARD_RESTORE' }
  | { type: 'YES' }
  | { type: 'NO' }
  | { type: 'HAND_LOST' }
  | { type: 'HAND_BACK' }
  | { type: 'HELP_TOGGLE' }
  /** Phase IV adaptive layout: the note "made bigger from earlier visits" is also the undo, on every screen */
  | { type: 'GAZE_ADAPT_OFF' }
  | { type: 'FINISH' }
  | { type: 'NEW_SENTENCE' }
  | { type: 'EDIT' }
  /** Bluetooth: someone and/or somewhere was detected. `profile` = that person's saved settings, if any */
  | {
      type: 'CONTEXT_DETECTED';
      userId: string | null;
      place: Place | null;
      demo: boolean;
      profile?: Settings | null;
      /** from the scanner's device list, used only when this person has no saved profile yet */
      gender?: Gender | null;
    }
  | { type: 'CONTEXT_CLEARED' }
  /** "this is wrong": undo what the detection changed and do not apply it again */
  | { type: 'CONTEXT_IGNORE' }
  /** answer to "Bluetooth says you are at <place>. Switch?" while a message is being built */
  | { type: 'CONTEXT_SWITCH_ACCEPT' }
  | { type: 'CONTEXT_SWITCH_REFUSE' }
  /** take back an accepted switch (error recovery) */
  | { type: 'CONTEXT_SWITCH_UNDO' }
  /** the sentence server answered; accepted only if it is still the sentence being waited for and passes the safety rule */
  | { type: 'SENTENCE_SERVER'; sentence: string; words: string[]; attempt: number }
  /** study mode only: start the next trial from the context screen, keeping the settings */
  | { type: 'STUDY_RESTART'; alphabet?: Alphabet }
  /** open / close the "My words" panel */
  | { type: 'WORDS_OPEN' }
  | { type: 'WORDS_CLOSE' }
  /** a change to the user's words; the machine ignores it, src/content/ContentBridge.tsx carries it out */
  | { type: 'CONTENT'; action: ContentAction }
  /** a choice on the account gate (screen 01); the machine ignores it, src/account/AccountBridge.tsx carries it out */
  | {
      type: 'ACCOUNT';
      action: 'signup' | 'login' | 'create' | 'back' | 'skip' | 'continue' | 'saved' | 'signout';
    }
  /** the account gate is on screen: raising the hand must not skip it */
  | { type: 'ACCOUNT_GATE'; open: boolean }
  /** what the account keeps, applied after a login (null = nothing saved yet) */
  | { type: 'ACCOUNT_SETTINGS'; name: string; settings: Settings | null; place: Place | null }
  /** the person left the account: back to screen 01 with the settings of this computer */
  | { type: 'ACCOUNT_LEAVE'; settings: Settings }
  /**
   * Accounts only, on any screen: share the camera with the local face tool and recognise faces. With `expressions` it
   * also guesses the expression and may offer calm mode (the offer still asks).
   */
  | { type: 'FACE_WATCH'; expressions: boolean };

export const DEFAULT_SETTINGS: Settings = {
  hand: 'right',
  alphabet: 'english',
  textSize: 'normal',
  contrast: 'standard',
  dwell: 'auto',
  voice: true,
  feedback: true,
  gender: 'unset',
  ar: false,
  gazeHints: false,
  gazeAway: false,
  gazeAwaySec: 6,
  gazeHighlight: false,
  gazeAdapt: false,
  gazeCursor: true,
  gazePointer: false,
};

/* ---------- pure helpers ---------- */

/** space = a new word, delete = take the last letter back, cancel = go back (thumbs down), done = finish (thumbs up) */
export function controlEvent(action: 'space' | 'delete' | 'cancel' | 'done' | undefined): Ev {
  switch (action) {
    case 'delete':
      return { type: 'DELETE' };
    case 'cancel':
      return { type: 'NO' };
    case 'done':
      return { type: 'YES' };
    default:
      return { type: 'SPACE' };
  }
}

type Wrapped = { context: Ctx };

const wordIsEmpty = ({ context }: Wrapped) => context.word.length === 0;
/** spelt word that is not in the context list AND has a close list match -> screen 09 */
const needsSuggestion = ({ context }: Wrapped) =>
  context.alphabet === 'english' && // there is no Arabic word list yet
  context.word.length > 0 &&
  !isKnownWord(context.word, context.place) &&
  closestMatch(context.word, context.place) !== null;
const hasWords = ({ context }: Wrapped) => context.words.length > 0;
const wordsAfterPush = ({ context }: Wrapped) => context.words.length + (context.word ? 1 : 0) > 0;
const isIdle = ({ context }: Wrapped) => context.overlay === 'none';

/* ---------- machine ---------- */

const cameraControls = {
  CAMERA_PANEL: { guard: 'idle', actions: 'toggleCameraPanel' },
  FACE_OPTION: { guard: 'idle', actions: 'chooseFace' },
  START_SHARING: { guard: 'idle', actions: 'startSharing' },
} as const;

/** the states before the first letter or card: a detection may still change the place and the settings there */
const detect = {
  FACE_CONFIRM: { guard: 'idle', actions: 'confirmFace' },
  CONTEXT_DETECTED: { actions: ['noteDetected', 'applyDetected'] },
} as const;
/**
 * The states while a message is being built: a detection is remembered and a new place is ASKED about, never applied.
 * Accepting in review (11) rebuilds the sentence for the new place.
 */
const ask = {
  CONTEXT_DETECTED: { actions: ['noteDetected', 'askSwitch'] },
  CONTEXT_SWITCH_ACCEPT: { guard: 'idle', actions: 'acceptSwitch' },
  CONTEXT_SWITCH_REFUSE: { guard: 'idle', actions: 'refuseSwitch' },
  CONTEXT_SWITCH_UNDO: { guard: 'idle', actions: 'undoSwitch' },
} as const;

export const signScribeMachine = setup({
  types: {
    context: {} as Ctx,
    events: {} as Ev,
    input: {} as Partial<Settings> | undefined,
  },
  guards: {
    idle: isIdle,
    helpOpen: ({ context }) => context.overlay === 'help',
    wordsOpen: ({ context }) => context.overlay === 'words',
    handLostOpen: ({ context }) => context.overlay === 'handLost',
    helpOverHandLost: ({ context }) =>
      context.overlay === 'help' && context.overlayBefore === 'handLost',
    wordEmpty: wordIsEmpty,
    needsSuggestion,
    hasWords,
    wordsAfterPush,
    serverSentenceOk: ({ context, event }) =>
      event.type === 'SENTENCE_SERVER' &&
      context.overlay === 'none' &&
      !context.sentenceConfirmed &&
      event.attempt === context.sentenceAttempt &&
      event.words.length === context.words.length &&
      event.words.every((w, i) => w === context.words[i]) &&
      validateSentence(
        context.words,
        event.sentence,
        context.alphabet === 'arabic' ? 'arabic' : 'english',
      ).ok,
    alphabetAvailable: ({ event }) =>
      event.type === 'CHOOSE_ALPHABET' && AVAILABLE_ALPHABETS.includes(event.alphabet),
    confirmedControl: ({ context, event }) =>
      event.type === 'LETTER_CONFIRMED' &&
      alphabetOfSetting(context.alphabet).controls[event.letter] !== undefined,
    methodIsCard: ({ context }) => context.method === 'card',
    chosenIsCard: ({ event }) => event.type === 'CHOOSE_METHOD' && event.method === 'card',
    candidateExists: ({ context }) => context.candidate !== null,
    oneWordLeft: ({ context }) => context.words.length <= 1,
  },
  actions: {
    toggleCameraPanel: assign(({ context }) => ({
      cameraPanel: !context.cameraPanel,
      face: configure(context.face, 'cancel'),
    })),
    chooseFace: assign(({ context, event }) =>
      context.cameraPanel && context.sharing && event.type === 'FACE_OPTION'
        ? { face: configure(context.face, event.choice) }
        : {},
    ),
    // A face is only a session ID. Bluetooth keeps exclusive ownership of saved settings and place.
    confirmFace: assign(({ context, event }) => {
      const { face, detected, word, words } = context;
      if (
        event.type !== 'FACE_CONFIRM' ||
        event.userId !== face.candidate ||
        !face.options.identify ||
        (detected?.userId && detected.userId !== event.userId) ||
        word ||
        words.length ||
        face.options.action !== 'watch'
      )
        return {};
      return { face: { ...face, confirmed: event.userId } };
    }),
    rejectFace: assign(({ context: { face } }) =>
      face.options.identify && face.options.action === 'watch'
        ? {
            face: {
              ...face,
              rejected: face.candidate ?? face.confirmed,
              candidate: null,
              confirmed: null,
            },
          }
        : {},
    ),
    ignoreFace: assign(({ context: { face } }) =>
      face.options.identify && !face.prompt ? { face: configure(face, 'identify') } : {},
    ),
    updateFace: assign(({ context, event }) =>
      context.sharing && event.type === 'FACE_PUSH'
        ? { face: receive(context.face, event.push, event.now, false, event.holding) }
        : {},
    ),
    updateSpelling: assign(({ context, event }) =>
      context.sharing && event.type === 'FACE_PUSH'
        ? {
            face: receive(
              context.face,
              event.push,
              event.now,
              true,
              event.holding || context.overlay !== 'none' || !!context.candidate,
            ),
          }
        : {},
    ),
    loseFace: assign(({ context }) => (context.sharing ? { face: unavailable(context.face) } : {})),
    spellingMiss: assign({ face: ({ context }) => miss(context.face, Date.now()) }),
    answerCalm: assign(({ context, event }) =>
      event.type === 'CALM' ? { face: respond(context.face, event.accept) } : {},
    ),
    leaveSpell: assign({ face: ({ context }) => ({ ...context.face, calm: FACE_OFF.calm }) }),
    startSharing: assign(({ context }) =>
      context.cameraPanel ? { sharing: true, shareStatus: 'connecting' as const } : {},
    ),
    stopSharing: assign({ face: FACE_OFF, sharing: false, shareStatus: 'connecting' as const }),
    reportSharing: assign(({ context, event }) =>
      context.sharing && event.type === 'SHARE_STATUS' ? { shareStatus: event.status } : {},
    ),
    setHand: assign(({ event }) => (event.type === 'CHOOSE_HAND' ? { hand: event.hand } : {})),
    setAlphabet: assign(({ event }) =>
      event.type === 'CHOOSE_ALPHABET' ? { alphabet: event.alphabet } : {},
    ),
    /** the study may ask for the language of its task words */
    setStudyAlphabet: assign(({ event }) =>
      event.type === 'STUDY_RESTART' && event.alphabet ? { alphabet: event.alphabet } : {},
    ),
    setTextSize: assign(({ event }) =>
      event.type === 'CHOOSE_TEXT_SIZE' ? { textSize: event.textSize } : {},
    ),
    setContrast: assign(({ event }) =>
      event.type === 'CHOOSE_CONTRAST' ? { contrast: event.contrast } : {},
    ),
    setGender: assign(({ event }) =>
      event.type === 'CHOOSE_GENDER' ? { gender: event.gender } : {},
    ),
    setDwell: assign(({ event }) => (event.type === 'CHOOSE_DWELL' ? { dwell: event.dwell } : {})),
    setAr: assign(({ event }) => (event.type === 'CHOOSE_AR' ? { ar: event.ar } : {})),
    setVoice: assign(({ event }) => (event.type === 'CHOOSE_VOICE' ? { voice: event.voice } : {})),
    setOutput: assign(({ event }) =>
      event.type === 'CHOOSE_OUTPUT' ? { voice: event.voice, feedback: event.feedback } : {},
    ),
    adaptOff: assign({ gazeAdapt: false }),
    setGaze: assign(({ event }) => {
      if (event.type !== 'CHOOSE_GAZE') return {};
      // only the parts the event names change (a tile toggles one helper)
      const keys = [
        'gazeHints',
        'gazeAway',
        'gazeAwaySec',
        'gazeHighlight',
        'gazeAdapt',
        'gazeCursor',
        'gazePointer',
      ] as const;
      return Object.fromEntries(
        keys.filter((k) => event[k] !== undefined).map((k) => [k, event[k]]),
      );
    }),
    setPlace: assign(({ event }) =>
      event.type === 'CHOOSE_CONTEXT' ? { place: event.place, placeChosen: true } : {},
    ),
    /** remember the detection (any screen); an ignored detection stays ignored until a different one arrives */
    noteDetected: assign(({ context, event }) => {
      if (event.type !== 'CONTEXT_DETECTED') return {};
      const d: Detected = { userId: event.userId, place: event.place, demo: event.demo };
      if (context.detectedIgnored === detectedKey(d)) return {};
      return { detected: d, detectedIgnored: null };
    }),
    /** before the message starts: load that place (unless the person chose one) and that person's saved settings */
    applyDetected: assign(({ context, event }) => {
      if (event.type !== 'CONTEXT_DETECTED') return {};
      if (context.detectedIgnored === detectedKey(event)) return {};
      const before = context.beforeDetect ?? {
        place: context.place,
        settings: {
          hand: context.hand,
          alphabet: context.alphabet,
          textSize: context.textSize,
          contrast: context.contrast,
          dwell: context.dwell,
          voice: context.voice,
          feedback: context.feedback,
          gender: context.gender,
          ar: context.ar,
        },
      };
      return {
        beforeDetect: before,
        ...(event.place && !context.placeChosen ? { place: event.place } : {}),
        ...(event.userId && event.profile ? event.profile : {}),
        // a person seen for the first time: their device list entry may say which page colours to use
        ...(event.userId && !event.profile && event.gender ? { gender: event.gender } : {}),
      };
    }),
    /** nothing is detected any more (person left, scanner or server gone): forget the detection and any "ignore" of it */
    clearDetected: assign({
      detected: null,
      detectedIgnored: null,
      beforeDetect: null,
      pendingPlace: null,
      refusedPlace: null,
    }),
    /**
     * During the message: a detected place that differs from the place in use is only ASKED about (never switched
     * silently). A place already refused for this message, or an ignored detection, is not asked again.
     */
    askSwitch: assign(({ context, event }) => {
      if (event.type !== 'CONTEXT_DETECTED' || !event.place) return {};
      if (context.detectedIgnored === detectedKey(event)) return {};
      if (event.place === context.place) return { pendingPlace: null };
      if (event.place === context.refusedPlace) return {};
      return { pendingPlace: event.place };
    }),
    acceptSwitch: assign(({ context }) =>
      context.pendingPlace
        ? {
            switchedFrom: context.place,
            place: context.pendingPlace,
            placeChosen: true,
            pendingPlace: null,
            refusedPlace: null,
          }
        : {},
    ),
    refuseSwitch: assign(({ context }) =>
      context.pendingPlace ? { refusedPlace: context.pendingPlace, pendingPlace: null } : {},
    ),
    undoSwitch: assign(({ context }) =>
      context.switchedFrom
        ? { place: context.switchedFrom, refusedPlace: context.place, switchedFrom: null }
        : {},
    ),
    /** a new message: an old question, refusal or undo no longer applies */
    forgetSwitch: assign({ pendingPlace: null, refusedPlace: null, switchedFrom: null }),
    ignoreDetected: assign(({ context }) => {
      if (!context.detected) return {};
      const b = context.beforeDetect;
      return {
        detectedIgnored: detectedKey(context.detected),
        detected: null,
        beforeDetect: null,
        ...(b ? { ...b.settings } : {}),
        ...(b && !context.placeChosen ? { place: b.place } : {}),
      };
    }),
    setMethod: assign(({ event }) =>
      event.type === 'CHOOSE_METHOD' ? { method: event.method } : {},
    ),
    /** the control class of a LETTER_CONFIRMED does what the same hand gesture does */
    raiseControl: raise(({ context, event }) =>
      controlEvent(
        event.type === 'LETTER_CONFIRMED'
          ? alphabetOfSetting(context.alphabet).controls[event.letter]
          : undefined,
      ),
    ),
    setCandidate: assign(({ event }) =>
      event.type === 'LETTER_CANDIDATE' ? { candidate: event.candidate } : {},
    ),
    clearCandidate: assign({ candidate: null }),
    addLetter: assign(({ context, event }) =>
      event.type === 'LETTER_ADD'
        ? { word: context.word + event.letter.toUpperCase().slice(0, 1), candidate: null }
        : {},
    ),
    appendLetter: assign(({ context, event }) =>
      event.type === 'LETTER_CONFIRMED'
        ? {
            word: context.word + glyphOf(alphabetOfSetting(context.alphabet), event.letter).text,
            candidate: null,
          }
        : {},
    ),
    /** delete the last letter; with no letters left, take back the last finished word */
    deleteLast: assign(({ context }) => {
      if (context.word.length > 0)
        return {
          word: dropLastGlyph(alphabetOfSetting(context.alphabet), context.word),
          candidate: null,
        };
      if (context.words.length > 0) return { words: context.words.slice(0, -1), candidate: null };
      return {};
    }),
    pushWord: assign(({ context }) => ({
      words: context.word ? [...context.words, context.word] : context.words,
      word: '',
      candidate: null,
    })),
    prepareSuggestion: assign(({ context }) => ({
      suggestion: {
        original: context.word,
        match: closestMatch(context.word, context.place) ?? context.word,
      },
      candidate: null,
    })),
    afterSpace: assign({ afterWord: 'spell' as const }),
    afterDone: assign({ afterWord: 'review' as const }),
    acceptSuggestion: assign(({ context }) => ({
      words: [...context.words, context.suggestion ? context.suggestion.match : context.word],
      word: '',
      suggestion: null,
    })),
    rejectSuggestion: assign(({ context }) => ({
      words: [...context.words, context.suggestion ? context.suggestion.original : context.word],
      word: '',
      suggestion: null,
    })),
    /** "Delete letters" on screen 09: put the word back and drop its last letter */
    reopenWord: assign(({ context }) => ({
      word: dropLastGlyph(
        alphabetOfSetting(context.alphabet),
        context.suggestion?.original ?? context.word,
      ),
      suggestion: null,
    })),
    setCardCandidate: assign(({ event }) =>
      event.type === 'CARD_CANDIDATE' ? { cardCandidate: event.candidate } : {},
    ),
    clearCardCandidate: assign({ cardCandidate: null }),
    addCard: assign(({ context, event }) =>
      event.type === 'CARD_ADDED'
        ? { words: [...context.words, event.word.toUpperCase()], cardCandidate: null }
        : {},
    ),
    dropLastWord: assign(({ context }) => ({ words: context.words.slice(0, -1) })),
    confirmHeldCard: assign(({ context }) =>
      context.cardCandidate
        ? {
            words: [...context.words, context.cardCandidate.word.toUpperCase()],
            cardCandidate: null,
            removedWord: null,
          }
        : {},
    ),
    removeLastWord: assign(({ context }) => ({
      words: context.words.slice(0, -1),
      removedWord: context.words[context.words.length - 1] ?? null,
    })),
    restoreWord: assign(({ context }) =>
      context.removedWord
        ? { words: [...context.words, context.removedWord], removedWord: null }
        : {},
    ),
    clearMessage: assign({
      word: '',
      words: [],
      candidate: null,
      cardCandidate: null,
      removedWord: null,
      suggestion: null,
      sentence: '',
      sentenceAttempt: 0,
      sentenceConfirmed: false,
      sentenceSource: 'offline' as const,
      pendingPlace: null,
      refusedPlace: null,
      switchedFrom: null,
    }),
    resetSession: assign({
      face: FACE_OFF,
      cameraPanel: false,
      accountGate: false,
      sharing: false,
      shareStatus: 'connecting' as const,
      word: '',
      words: [],
      candidate: null,
      cardCandidate: null,
      suggestion: null,
      sentence: '',
      sentenceAttempt: 0,
      sentenceConfirmed: false,
      sentenceSource: 'offline' as const,
      overlay: 'none' as const,
      overlayBefore: 'none' as const,
      placeChosen: false,
      detectedIgnored: null,
      beforeDetect: null,
      pendingPlace: null,
      refusedPlace: null,
      switchedFrom: null,
    }),
    resetChoices: assign({
      place: 'Clinic' as const,
      method: 'spell' as const,
      afterWord: 'spell' as const,
    }),
    computeSentence: assign(({ context }) => ({
      sentence: offlineSentence(context.words, context.place, 0, context.alphabet),
      sentenceAttempt: 0,
      sentenceConfirmed: false,
      sentenceSource: 'offline' as const,
    })),
    tryAnother: assign(({ context }) => ({
      sentenceAttempt: context.sentenceAttempt + 1,
      sentence: offlineSentence(
        context.words,
        context.place,
        context.sentenceAttempt + 1,
        context.alphabet,
      ),
      sentenceSource: 'offline' as const,
    })),
    applyServerSentence: assign(({ event }) =>
      event.type === 'SENTENCE_SERVER'
        ? { sentence: event.sentence.trim(), sentenceSource: 'server' as const }
        : {},
    ),
    confirmSentence: assign({ sentenceConfirmed: true }),
    unconfirmSentence: assign({ sentenceConfirmed: false }),
    handLost: assign({ overlay: 'handLost' as const }),
    openWords: assign({ overlay: 'words' as const }),
    closeWords: assign({ overlay: 'none' as const }),
    handBack: assign({ overlay: 'none' as const }),
    handLostBehindHelp: assign({ overlayBefore: 'handLost' as const }),
    handBackBehindHelp: assign({ overlayBefore: 'none' as const }),
    toggleHelp: assign(({ context }) =>
      context.overlay === 'help'
        ? { overlay: context.overlayBefore, overlayBefore: 'none' as const }
        : { overlay: 'help' as const, overlayBefore: context.overlay },
    ),
  },
}).createMachine({
  id: 'signscribe',
  context: ({ input }): Ctx => ({
    ...DEFAULT_SETTINGS,
    ...input,
    face: FACE_OFF,
    cameraPanel: false,
    accountGate: false,
    account: null,
    sharing: false,
    shareStatus: 'connecting',
    place: 'Clinic',
    method: 'spell',
    word: '',
    words: [],
    candidate: null,
    suggestion: null,
    cardCandidate: null,
    removedWord: null,
    afterWord: 'spell',
    sentence: '',
    sentenceAttempt: 0,
    sentenceConfirmed: false,
    sentenceSource: 'offline',
    overlay: 'none',
    overlayBefore: 'none',
    detected: null,
    detectedIgnored: null,
    placeChosen: false,
    beforeDetect: null,
    pendingPlace: null,
    refusedPlace: null,
    switchedFrom: null,
  }),
  initial: 'welcome',
  // Overlay events that work from every state. Child states guard on `idle`, so when an overlay is
  // open their handlers do not fire and the event bubbles up to these.
  on: {
    STOP_SHARING: { actions: 'stopSharing' },
    FACE_PUSH: { actions: 'updateFace' },
    FACE_UNAVAILABLE: { actions: 'loseFace' },
    FACE_IGNORE: { guard: 'idle', actions: 'ignoreFace' },
    FACE_REJECT: { guard: 'idle', actions: 'rejectFace' },
    SHARE_STATUS: { actions: 'reportSharing' },
    HELP_TOGGLE: { actions: 'toggleHelp' },
    GAZE_ADAPT_OFF: { actions: 'adaptOff' },
    ACCOUNT_GATE: {
      actions: assign(({ event }) =>
        event.type === 'ACCOUNT_GATE' ? { accountGate: event.open } : {},
      ),
    },
    ACCOUNT_SETTINGS: {
      actions: assign(({ event }) =>
        event.type === 'ACCOUNT_SETTINGS'
          ? {
              ...(event.settings ?? DEFAULT_SETTINGS),
              account: event.name,
              place: event.place ?? ('Clinic' as const),
            }
          : {},
      ),
    },
    ACCOUNT_LEAVE: {
      target: '.welcome',
      actions: [
        'resetSession',
        'resetChoices',
        assign(({ event }) =>
          event.type === 'ACCOUNT_LEAVE'
            ? { ...event.settings, account: null, accountGate: true }
            : {},
        ),
      ],
    },
    FACE_WATCH: {
      actions: assign(({ context: { face, sharing }, event }) =>
        event.type === 'FACE_WATCH'
          ? {
              face: watchFace(face, event.expressions),
              ...(sharing ? {} : { sharing: true, shareStatus: 'connecting' as const }),
            }
          : {},
      ),
    },
    // the eye settings can also be changed from the gaze panel (?gaze=1) on any screen, not only on 14
    CHOOSE_GAZE: { actions: 'setGaze' },
    STUDY_RESTART: {
      target: '.context',
      actions: ['resetSession', 'resetChoices', 'setStudyAlphabet'],
    },
    // Bluetooth context: remembered on every screen; applied only before the message starts (the states that spread `detect`)
    CONTEXT_DETECTED: { actions: 'noteDetected' },
    CONTEXT_CLEARED: { actions: 'clearDetected' },
    CONTEXT_IGNORE: { actions: 'ignoreDetected' },
    NO: [
      { guard: 'helpOpen', actions: 'toggleHelp' },
      { guard: 'wordsOpen', actions: 'closeWords' },
    ],
    YES: { guard: 'wordsOpen', actions: 'closeWords' },
    WORDS_OPEN: { guard: 'idle', actions: 'openWords' },
    WORDS_CLOSE: { guard: 'wordsOpen', actions: 'closeWords' },
    HAND_BACK: [
      { guard: 'handLostOpen', actions: 'handBack' },
      { guard: 'helpOverHandLost', actions: 'handBackBehindHelp' },
    ],
  },
  states: {
    /* 01 */ welcome: {
      on: {
        ...detect,
        ...cameraControls,
        WAKE: {
          guard: ({ context }) =>
            context.overlay === 'none' && !context.cameraPanel && !context.accountGate,
          target: 'cameraCheck',
        },
        NO: {
          // on the account gate thumbs down means "back" (src/account/AccountBridge.tsx)
          guard: ({ context }) =>
            context.overlay === 'none' && context.cameraPanel && !context.accountGate,
          actions: 'toggleCameraPanel',
        },
      },
    },
    /* 02 */ cameraCheck: {
      on: {
        ...detect,
        CHECKS_PASSED: { guard: 'idle', target: 'preferences' },
        NO: { guard: 'idle', target: 'welcome' },
      },
    },
    /* 03 */ preferences: {
      on: {
        ...detect,
        CHOOSE_HAND: { guard: 'idle', actions: 'setHand' },
        CHOOSE_GENDER: { guard: 'idle', actions: 'setGender' },
        CHOOSE_ALPHABET: { guard: and(['idle', 'alphabetAvailable']), actions: 'setAlphabet' },
        YES: { guard: 'idle', target: 'comfort' },
        NO: { guard: 'idle', target: 'cameraCheck' },
      },
    },
    /* 14 (no Figma frame): comfort settings, shown right after 03 */ comfort: {
      on: {
        ...detect,
        ...cameraControls,
        CHOOSE_TEXT_SIZE: { guard: 'idle', actions: 'setTextSize' },
        CHOOSE_CONTRAST: { guard: 'idle', actions: 'setContrast' },
        CHOOSE_DWELL: { guard: 'idle', actions: 'setDwell' },
        CHOOSE_VOICE: { guard: 'idle', actions: 'setVoice' },
        CHOOSE_OUTPUT: { guard: 'idle', actions: 'setOutput' },
        CHOOSE_AR: { guard: 'idle', actions: 'setAr' },
        CHOOSE_GAZE: { guard: 'idle', actions: 'setGaze' },
        YES: [
          {
            guard: ({ context }) => context.overlay === 'none' && context.cameraPanel,
            actions: 'toggleCameraPanel',
          },
          { guard: 'idle', target: 'context' },
        ],
        NO: [
          {
            guard: ({ context }) => context.overlay === 'none' && context.cameraPanel,
            actions: 'toggleCameraPanel',
          },
          { guard: 'idle', target: 'preferences' },
        ],
      },
    },
    /* 04 */ context: {
      on: {
        ...detect,
        CHOOSE_CONTEXT: { guard: 'idle', actions: 'setPlace' },
        YES: { guard: 'idle', target: 'method' },
        NO: { guard: 'idle', target: 'comfort' },
      },
    },
    /* 05 */ method: {
      on: {
        ...detect,
        CHOOSE_METHOD: { guard: 'idle', actions: 'setMethod' },
        YES: [
          { guard: and(['idle', 'methodIsCard']), target: 'cards' },
          { guard: 'idle', target: 'spell' },
        ],
        NO: { guard: 'idle', target: 'context' },
      },
    },
    /* 06 / 07 */ spell: {
      initial: 'ready',
      exit: 'leaveSpell',
      on: {
        ...ask,
        FACE_PUSH: { actions: 'updateSpelling' },
        FACE_MISS: { guard: 'idle', actions: 'spellingMiss' },
        HAND_LOST: [
          { guard: 'helpOpen', actions: 'handLostBehindHelp' },
          { guard: 'idle', actions: ['handLost', 'spellingMiss'] },
        ],
        // a control class (static or dynamic) arrives without a candidate, also while no letter is being recognised
        LETTER_CONFIRMED: {
          guard: and(['idle', 'confirmedControl']),
          actions: ['clearCandidate', 'raiseControl'],
        },
        DELETE: { guard: 'idle', actions: 'deleteLast', target: '.ready' },
        LETTER_ADD: { guard: 'idle', actions: 'addLetter', target: '.ready' },
        SPACE: [
          { guard: and(['idle', 'wordEmpty']), target: '.ready', actions: 'clearCandidate' },
          {
            guard: and(['idle', 'needsSuggestion']),
            target: 'wordSuggestion',
            actions: ['afterSpace', 'prepareSuggestion'],
          },
          { guard: 'idle', target: '.ready', actions: 'pushWord' },
        ],
        YES: [
          {
            guard: and(['idle', 'needsSuggestion']),
            target: 'wordSuggestion',
            actions: ['afterDone', 'prepareSuggestion'],
          },
          {
            guard: and(['idle', 'wordsAfterPush']),
            target: 'review',
            actions: ['pushWord', 'computeSentence'],
          },
        ],
      },
      states: {
        ready: {
          on: {
            CALM: { guard: 'idle', actions: 'answerCalm' },
            LETTER_CANDIDATE: { guard: 'idle', target: 'recognizing', actions: 'setCandidate' },
            NO: { guard: 'idle', target: '#signscribe.method' },
          },
        },
        recognizing: {
          on: {
            LETTER_CANDIDATE: { guard: 'idle', actions: 'setCandidate' },
            LETTER_CONFIRMED: [
              // a class the alphabet file marks as a command does the same as the hand gesture
              {
                guard: and(['idle', 'confirmedControl']),
                target: 'ready',
                actions: ['clearCandidate', 'raiseControl'],
              },
              { guard: 'idle', target: 'ready', actions: 'appendLetter' },
            ],
            CANDIDATE_LOST: { guard: 'idle', target: 'ready', actions: 'clearCandidate' },
            NO: { guard: 'idle', target: 'ready', actions: 'clearCandidate' },
          },
        },
      },
    },
    /* 09 */ wordSuggestion: {
      on: {
        // the question is kept, and asked on the next screen: here the person is answering the word suggestion
        CONTEXT_DETECTED: ask.CONTEXT_DETECTED,
        HAND_LOST: [
          { guard: 'helpOpen', actions: 'handLostBehindHelp' },
          { guard: 'idle', actions: 'handLost' },
        ],
        WORD_ACCEPT: [
          {
            guard: and(['idle', ({ context }) => context.afterWord === 'review']),
            target: 'review',
            actions: ['acceptSuggestion', 'computeSentence'],
          },
          { guard: 'idle', target: 'spell', actions: 'acceptSuggestion' },
        ],
        YES: [
          {
            guard: and(['idle', ({ context }) => context.afterWord === 'review']),
            target: 'review',
            actions: ['acceptSuggestion', 'computeSentence'],
          },
          { guard: 'idle', target: 'spell', actions: 'acceptSuggestion' },
        ],
        WORD_REJECT: [
          {
            guard: and(['idle', ({ context }) => context.afterWord === 'review']),
            target: 'review',
            actions: ['rejectSuggestion', 'computeSentence'],
          },
          { guard: 'idle', target: 'spell', actions: 'rejectSuggestion' },
        ],
        NO: [
          {
            guard: and(['idle', ({ context }) => context.afterWord === 'review']),
            target: 'review',
            actions: ['rejectSuggestion', 'computeSentence'],
          },
          { guard: 'idle', target: 'spell', actions: 'rejectSuggestion' },
        ],
        DELETE: { guard: 'idle', target: 'spell', actions: 'reopenWord' },
      },
    },
    /* 10 */ cards: {
      on: {
        ...ask,
        HAND_LOST: [
          { guard: 'helpOpen', actions: 'handLostBehindHelp' },
          { guard: 'idle', actions: 'handLost' },
        ],
        CARD_CANDIDATE: { guard: 'idle', actions: 'setCardCandidate' },
        CARD_LOST: { guard: 'idle', actions: 'clearCardCandidate' },
        CARD_ADDED: { guard: 'idle', actions: 'addCard' },
        CARD_CONFIRM: { guard: 'idle', actions: 'confirmHeldCard' },
        CARD_REMOVE_LAST: { guard: and(['idle', 'hasWords']), actions: 'removeLastWord' },
        CARD_RESTORE: { guard: 'idle', actions: 'restoreWord' },
        YES: { guard: and(['idle', 'hasWords']), target: 'review', actions: 'computeSentence' },
        DELETE: { guard: 'idle', actions: 'dropLastWord' },
        NO: { guard: 'idle', target: 'method' },
      },
    },
    /* 11 */ review: {
      on: {
        ...ask,
        // the sentence is rebuilt for the new place (its word style differs per place)
        CONTEXT_SWITCH_ACCEPT: { guard: 'idle', actions: ['acceptSwitch', 'computeSentence'] },
        CONTEXT_SWITCH_UNDO: { guard: 'idle', actions: ['undoSwitch', 'computeSentence'] },
        SENTENCE_SERVER: { guard: 'serverSentenceOk', actions: 'applyServerSentence' },
        YES: { guard: 'idle', target: 'share', actions: 'confirmSentence' },
        NO: { guard: 'idle', actions: 'tryAnother' },
        DELETE: [
          { guard: and(['idle', 'oneWordLeft']), target: 'method', actions: 'clearMessage' },
          { guard: 'idle', actions: ['dropLastWord', 'computeSentence'] },
        ],
        // "Need to add more? Show a card or spell a word." keeps the words already collected.
        CHOOSE_METHOD: [
          { guard: and(['idle', 'chosenIsCard']), target: 'cards', actions: 'setMethod' },
          { guard: 'idle', target: 'spell', actions: 'setMethod' },
        ],
      },
    },
    /* 12 */ share: {
      on: {
        FINISH: { guard: 'idle', target: 'welcome', actions: 'resetSession' },
        NEW_SENTENCE: { guard: 'idle', target: 'method', actions: 'clearMessage' },
        EDIT: { guard: 'idle', target: 'review', actions: 'unconfirmSentence' },
        NO: { guard: 'idle', target: 'review', actions: 'unconfirmSentence' },
      },
    },
  },
});

/* ---------- derived view ---------- */

/** Screen number 1-14 for a snapshot: overlays win over the underlying state. */
export function screenOf(value: unknown, ctx: Pick<Ctx, 'overlay'>): number {
  if (ctx.overlay === 'help') return 13;
  if (ctx.overlay === 'handLost') return 8;
  if (typeof value === 'object' && value !== null && 'spell' in value) {
    return (value as { spell: string }).spell === 'recognizing' ? 7 : 6;
  }
  switch (value) {
    case 'welcome':
      return 1;
    case 'cameraCheck':
      return 2;
    case 'preferences':
      return 3;
    case 'comfort':
      return 14;
    case 'context':
      return 4;
    case 'method':
      return 5;
    case 'wordSuggestion':
      return 9;
    case 'cards':
      return 10;
    case 'review':
      return 11;
    case 'share':
      return 12;
    default:
      return 1;
  }
}

export const SCREEN_NAMES = [
  'Welcome',
  'Camera check',
  'Preferences',
  'Context',
  'Method',
  'Spell ready',
  'Spell recognizing',
  'Hand lost',
  'Word suggestion',
  'Picture card',
  'Review sentence',
  'Share',
  'Gesture guide',
  'Comfort settings',
] as const;
