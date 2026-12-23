# Definition of done

Status values: **verified here** (a test or screenshot in the cloud proves it), **needs your camera** (only checkable on a real machine with a webcam), **not met** (later phase).

## Phase II grading sheet (HCI_Project_Phase_II_Fall_2026.docx) mapped to the repository

Status: **verified here** (tests or a run in the build environment prove the logic), **needs real hardware / my camera** (only checkable on a real machine), **not met**. "FAKE" = a simulated Bluetooth device or simulated hand paths, always labelled as such on screen and in every message. Nothing below states an accuracy: none was measured on real data.

| Sheet row | Pts | Files | Tests / checks | Status |
| --- | --- | --- | --- | --- |
| Scenario | 1 | `docs/phase1/SCENARIO_AND_PACT.md` (copied from the Phase I report, plus a Phase II variant with Bluetooth and the profile colours) | none (a document) | **written**; the Phase I PDF is the original |
| PACT (People, Activities, Context, Technologies) | 1 | `docs/phase1/SCENARIO_AND_PACT.md` (copied from the Phase I report, with Phase II additions) | none (a document) | **written**; the Phase I PDF is the original |
| Survey | 1 | `src/study/` (survey, protocol, export), `docs/STUDY.md`, `ml/analysis/study_report.py`; critical analysis in `docs/SURVEY_CRITIQUE.md`, needs survey in `docs/phase1/SURVEY_PHASE1.md` | `tests/study.test.ts`, `npm run e2e:study` | **verified here** (closed, balanced 5-point items with a neutral middle, covering satisfaction, engagement, usability and the 7 Lab 2 heuristics; export and analysis). **Not met:** no participant has answered it, and the wording needs a human review |
| Figma interface | 1 | `public/design/*.png` (13 frames), `src/screens/S01..S14`, `tools/compare/screens.mjs`; `docs/FLOW_AUDIT.md` (branch `docs/flow-audit`) lists the differences | `npm run compare`, `npm run layout`, `npm run axe`, `tests/machine.test.ts` | **verified here** with listed differences (see FLOW_AUDIT: e.g. an extra screen 14, oversized icons from two missing size tokens, hints that do nothing on screens 6, 8, 13) |
| Track the skeleton with MediaPipe and classify the movement with DollarPy | 1 | `tools/dollarpy/` (`hand_tracker.py`, `dollar_logic.py`, `record_templates.py`, `classify_live.py`, `simulate.py`); the same $P in `ml/signscribe_ml/dollar.py` and `src/recognition/dollarP.ts` | `tools/dollarpy/test_dollarpy.py` (real `dollarpy` package on generated paths; real MediaPipe on three still photographs of hands and on a blank picture), `ml/tests` (our $P equals dollarpy) | **verified here** for the logic. **Needs real hardware:** recording and live classification from a webcam. **Not met:** accuracy on real moving letters; ArSL moving letters (none decided). It tracks the hand skeleton and, by default, the shoulders, elbows and wrists (`--no-pose` for the fingertip alone) |
| Use Bluetooth to capture UserID and discover | 1 | `tools/bluetooth/` (`scan.py`, `ble_logic.py`, `devices.example.json`), server `presence` message (`src/nlp/protocol.ts`, `server/presence.ts`) | `tools/bluetooth/test_ble.py`, `tests/presence.test.ts`, `npm run e2e:context` | **verified here** with fake scans and a FAKE device. **Needs real hardware:** a real adapter, real devices (phones may rotate their address; use a band, beacon or tag) |
| Socket programming between the parts of the project | 1 | `server/` (WebSocket for the app + plain TCP for Python), `tools/common/server_link.py`, `server/examples/client.py`, `src/nlp/contextFeed.ts`, `src/nlp/sentenceClient.ts` | `tests/server.test.ts`, `tests/presence.test.ts`, `tests/letter-relay.test.ts` (real TCP and WebSocket), `tools/dollarpy/test_threads.py` (Lab 4 threads: camera reader + sender thread), `npm run e2e:server`, `npm run e2e:context`, `npm run demo -- --check` | **verified here**: scanner -> server -> app, dollarpy client -> server -> app, app -> server -> sentence, with limits, origin checks and no device address anywhere |
| Load different content based on context | 2 | `src/state/machine.ts` (`CONTEXT_*`), `src/nlp/ContextBridge.tsx`, `src/ui/DetectedChip.tsx`, `src/state/profiles.ts`; place packs in `src/data/contexts.json`, `src/nlp/words.ts`, `src/nlp/sentence.ts`; light/distance advice in `src/vision/context.ts` | `tests/bluetooth-context.test.ts`, `tests/context.test.ts`, `tests/dictionary.test.ts`, `tests/profile-theme.test.ts`, `npm run e2e:context` | **verified here** (place from FAKE Bluetooth loads that place's words, cards and sentence style; the person's saved settings load; the person's profile sets the page colours: male = blue and green, female = pink, from screen 03 or from the device list; visible override; nothing detected = as before). **Needs real hardware:** real Bluetooth detection, and override by pointing with a real camera |

How to demonstrate it: `tools/demo-all.md` (`npm run demo`, FAKE by default). Rows still open need work by the team, not code: the filled-in survey and the real-hardware runs. Scenario and PACT are in the Phase I PDF, which is not in this repository.

## Phase IV rows owned by Person B (branch `phase4/b-ar-context`)

| Sheet row | Pts | Files | Tests / checks | Status |
| --- | --- | --- | --- | --- |
| Display AR Object | 2 | Unity app `unity/SignScribeAR` (`unity/README.md`): each finished word in 3D on a Vuforia marker or the webcam picture, with a picture and explanation from Wikipedia; server `server/words.ts`, `server/wordInfo.ts`; app `src/nlp/WordBridge.tsx`; route in `docs/PHASE4.md`; optional in-app three.js tag `src/ar/` | `tests/word-relay.test.ts`, `tests/word-sender.test.ts`, `npm run e2e:words`, `npm run unity:check`; tag: `tests/ar-anchor.test.ts`, `npm run e2e`, `npm run e2e:ar-off` | **verified here**: the message chain app -> server -> TCP subscriber in a real browser, the lookup with a fake Wikipedia, the C# helpers. **Partly:** the Unity scripts compile only against a stand-in of the Unity API. **Needs my machine:** open in Unity, Vuforia marker, real Wikipedia picture, recording. **Not met:** joined Arabic letters in Unity; Youssef's and the TA's confirmation of the Unity route |
| Applying context awareness service from Scenario | 1 | `docs/CONTEXT_SERVICE.md` (12 rules, each with code path and test); new rule C7 in `src/state/machine.ts` (`askSwitch` …) and `src/ui/DetectedChip.tsx` | `tests/context-switch.test.ts` (19) plus the tests named in the table | **verified here** with a FAKE device (every rule's logic; a place found during the message is asked about, never switched silently). **Needs real hardware:** B-4, the real chain with a phone advertising `SS-CLINIC`; screenshots not taken yet |
| Heuristic Evaluation (compile part) | 1 | `docs/heuristic/template.md` | none (documents) | template **written**; the five evaluations and the merged `docs/HEURISTIC_EVALUATION.md` are **not met** yet |


| Item                                                                       | Phase | Status                                  | Evidence                                                                                     |
| -------------------------------------------------------------------------- | ----- | --------------------------------------- | -------------------------------------------------------------------------------------------- |
| Single state machine owns the screen; all events/transitions tested        | 1     | verified here                           | `tests/machine.test.ts` (85 tests)                                                           |
| Both overlays (hand lost, help) return to the previous state               | 1     | verified here                           | machine tests                                                                                |
| No dead end from any state                                                 | 1     | verified here                           | BFS test                                                                                     |
| Safety rule: screen 12 only after 11 + thumbs up                           | 1     | verified here                           | machine tests                                                                                |
| 13 screens are responsive components (no atomic CSS, no pixel coordinates) | 1     | verified here                           | `npm run compare` screenshots 1280x720, 1440x900, 1920x1080; no page overflow at those sizes |
| Visual match with the Figma export                                         | 1     | verified here (with listed differences) | `tools/compare/out/*/NN-*.compare.png`                                                       |
| No `<svg>` attribute errors in the browser console (icon sizes are CSS, not `width="var(...)"`) | 1 | verified here | `tests/icon.test.tsx`, `npm run e2e` (console check) |
| Contrast pairs match PLAN.md numbers                                       | 1     | verified here                           | `tests/contrast.test.ts`                                                                     |
| No font below 14px; labels 16px                                            | 1     | verified here                           | `tests/a11y-source.test.ts`                                                                  |
| No click/key handlers in screens or UI kit; simulator only with `?dev=1`   | 1     | verified here                           | `tests/a11y-source.test.ts`                                                                  |
| Settings persisted safely                                                  | 1     | verified here                           | `tests/settings.test.ts`                                                                     |
| Screen-reader behaviour (landmarks, aria-live)                             | 1     | needs your screen reader                | structure present; not tested with NVDA/VoiceOver                                            |
| Six gestures classified on synthetic hands (open, fist, up, down, point + none), rotation, size, position, noise | 2 | verified here (synthetic only) | `tests/gestures.test.ts` |
| Confusing pairs (fist / thumbs up, thumbs up / down, point / open, half curled) are not mixed up | 2 | verified here (synthetic only) | `tests/gestures.test.ts` |
| Debounce / hysteresis: a one-frame glitch does not change the gesture | 2 | verified here | `tests/gestures.test.ts` (GestureStabilizer) |
| Gestures recognised correctly on a real hand, real light, real distance | 2 | **needs your camera** | procedure in "Check on your own machine" (Vision debug panel shows label + confidence) |
| One-Euro pointer smooths jitter and follows fast moves | 2 | verified here (synthetic noise) | `tests/pointer.test.ts`; how it FEELS needs your camera |
| Dwell engine: fires after the hold, once, cancels, flicker grace, 96 px hit area, adaptive time | 2 | verified here | `tests/dwell.test.ts` |
| Controller: wake 2 s, help 1 s, thumbs, fist, palm, zone rules for right and left-handed signers, hand lost / back, setup checks, no double fire across screens | 2 | verified here | `tests/controller.test.ts` (38 tests) |
| Whole flow 01 -> 12 -> 01 with no mouse and no keyboard (mouse click and keys proven to do nothing) | 2 | verified here (synthetic landmarks) | `npm run e2e` (43 checks) |
| Fake camera opens, its picture is shown, a missing model gives a clear message, refused permission and no camera give clear messages | 2 | verified here | `npm run e2e` |
| MediaPipe HandLandmarker runs on a real webcam; fps and inference ms | 2 | **needs your camera** | `npm run models`, then read "camera fps" and "inference ms" in the Vision debug panel |
| Distance, light and command-zone thresholds feel right | 2 | **needs your camera** | constants in `src/vision/checks.ts`, `zones.ts`, `controller.ts` |
| No scrolling or overflow on any screen at 3 sizes, with and without live vision | 2 | verified here | `npm run layout` (78 screen/size combinations) |
| Context sensing, TTS                                                       | 3     | not met                                 |                                                                                              |
| Letter recognition                                                         | 4     | not met                                 | no model, no accuracy numbers                                                                |
| Card detection and tracking                                                | 5     | not met                                 |                                                                                              |
| Sentence server                                                            | 6     | not met                                 | sentence text is a placeholder                                                               |
| Study logger, e2e, axe, perf                                               | 7     | not met                                 |                                                                                              |

## Course requirement added (not yet built)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Two interaction techniques compared (satisfaction, engagement, usability, surveys) | study | not met | technique 2 undecided, see PLAN.md |
| Study logger: same task in both modes, time + errors + post-task survey | study (moved earlier) | not met | |
| Phase 2 gesture numbers measured on a real camera | 2 | needs my camera | `docs/PHASE2_CHECKLIST.md` |

## Phase 3 (context, settings, speech)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Settings: hand, text size, contrast, hold time, voice; applied at once, saved, old value migrated | 3 | verified here | `tests/settings.test.ts`, `tests/machine.test.ts` (14 comfort), `npm run e2e` (34 checks) |
| Screen 14 sits between 03 and 04, back/forward, overlays work over it | 3 | verified here | machine tests, e2e |
| Fixed hold times pin the dwell; automatic adapts | 3 | verified here | `tests/dwell.test.ts` |
| Context sensor: debounce 3 s / 2 s, hysteresis, no hand keeps distance state | 3 | verified here (synthetic readings) | `tests/context.test.ts` |
| Light/distance tips appear at the right moment on a real camera | 3 | needs my camera | tips on 06/07/09/10 |
| Speech: off switch, no repeat, never throws | 3 | verified here (fake synth) | `tests/speech.test.ts` |
| Speech is audible and understandable in the browser | 3 | needs my camera / speakers | |
| No overflow at Normal and Large text on 14 screens x 3 sizes x 2 modes; the layout step (and `verify`) now FAILS on any Normal or Large overflow | 3 | verified here (Linux: Normal 0, Large 0, Extra large 20 = KNOWN_ISSUES #3) | `npm run layout` (84 combos each), `tests/layout-rules.test.ts` |
| No overflow at Extra large text | 3 | not met | docs/KNOWN_ISSUES.md #3 |

## Study mode (comparison with keyboard and mouse)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Counterbalancing: each mode first for half, each set with each mode equally often | study | verified here | `tests/study.test.ts` |
| Both task sets can be produced by both methods (words are in the word list and on a card) | study | verified here | `tests/study.test.ts` |
| Survey follows Lab 3 (closed, balanced 5 points, neutral middle, one idea per item) and covers satisfaction, engagement, usability and the 7 Lab 2 heuristics | study | verified here (automatic checks of the rules) | `tests/study.test.ts`; wording itself needs a human review |
| Protocol (3 tasks, survey, 3 tasks, survey, comparison, done), invalid actions ignored | study | verified here | `tests/study.test.ts` |
| CSV / JSON export, summary uses only logged trials | study | verified here | `tests/study.test.ts` |
| Whole session in a browser: camera trial via gestures, give up, keyboard trial, surveys, CSV | study | verified here (synthetic hands) | `npm run e2e:study` |
| Study run with real participants | study | not met | no data collected |
| Camera method measured with letters or a real card | study | not met | needs Phase 4 / 5 |

## Phase 4 (letter recognition tooling; no model)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Dataset format documented and validated in Python and TypeScript | 4 | verified here | `docs/DATASET.md`, `ml/tests`, `tests/collect.test.ts` |
| Collection mode: countdown, quality rules, refuse bad takes with a reason, undo, export / import | 4 | verified here (synthetic hands) | `tests/collect.test.ts`, `npm run e2e:collect` |
| Collection mode works with a real camera and real hands | 4 | needs my camera | `/?collect=1` |
| Features and $P identical in Python and TypeScript; our $P equals dollarpy | 4 | verified here | golden files, `npm run ml:test`, `tests/recognition.test.ts` |
| A model written by Python gives the same letters and confidences in TypeScript | 4 | verified here | `ml/tests/golden_model.json` |
| Trainers refuse synthetic data, write a report with the method, never hand-typed numbers | 4 | verified here | `ml/tests/test_pipeline.py` |
| Letter hold / release / command-cancel / moving-sign logic | 4 | verified here (fake recognisers) | `tests/letters.test.ts` |
| Honest notice when there is no / a broken / a synthetic model | 4 | verified here | `src/recognition/LetterNotice.tsx`, models guard test |
| Letter recognition accuracy | 4 | not met | no model, no real data. Procedure: `docs/MODEL_HANDOFF.md` |
| Moving-letter (J, Z) accuracy | 4 | not met | same |
| Threshold values (`LETTER`) feel right | 4 | needs my camera | tune after a model exists |

## Alphabet pipeline (pictures -> honest evaluation -> model; tooling only, no model, no results)
| Item | Status | Evidence |
| --- | --- | --- |
| Label set is a config file (`config/alphabets/*.json`) read by Python and the web app; no letter list in code | verified here | `ml/tests/test_alphabet_import_eval.py`, `tests/alphabet.test.ts` |
| ArSL label set | not met | `arsl.json` is an unchecked TEMPLATE; the team must confirm it against their dataset |
| `ml/import_images.py`: folder of letter sub-folders -> takes, skips pictures with no hand, per-letter counts, `person` or `source` | verified here (fake detector for the logic; real MediaPipe on a blank picture, a broken file and 3 real hand photos: finds no hand / unreadable / 21 landmarks) | `ml/tests`, one smoke run |
| Import on a real labelled alphabet dataset | not met | no dataset chosen yet |
| `ml/evaluate.py`: leave-one-person/source/signer/session-out, per-letter precision/recall, 10 worst pairs, threshold view; refuses a same-person split | verified here (generated data; a leakage test proves a held-out person never reaches training, with and without augmentation) | `ml/tests` |
| k-NN against a small MLP on identical folds | verified here (logic) | `ml/tests` |
| Augmentation (rotate, x/y scale, mirror) keeps the shape: exact distances under rotation/mirror, bounded angle and ratio, same-factor scale is a no-op, extended fingers unchanged in 300 random draws; training side only | verified here | `ml/tests` |
| Whether augmentation helps on real hands | not met | run `evaluate.py --augment-ablation` on real data |
| Letter accuracy for the whole alphabet | not met | no real run: `docs/MODEL_RESULTS.md` is empty on purpose |
| Collection mode: guided run (letter prompt, countdown, auto-advance, retry, skip, stop) and per-letter gap view | verified here (synthetic hands) | `tests/guided.test.ts`, `npm run e2e:collect` |
| Collection mode: speed and comfort of a guided run with a real person | needs my camera | `/?collect=1` |
| Letter controller shows nothing below `LETTER.minConfidence`; the two best raw guesses appear only in the dev panel | verified here | `tests/letters.test.ts` |
| Exported model JSON format unchanged | verified here | `ml/tests`, `ml/validate_model.py` |

## Bluetooth presence (branch feat/ble-presence)
| Item | Status | Evidence |
| --- | --- | --- |
| Scanner config, matching of address / name / prefix to UserID and place, smoothing, heartbeat, back-off | verified here (fake scans) | `tools/bluetooth/test_ble.py` |
| `presence` message: strict fields, validation, own rate limit, memory-only store with 15 s expiry | verified here (real TCP socket) | `tests/presence.test.ts` |
| A device address or name never reaches a log line, a message, or the server | verified here | `tools/bluetooth/test_ble.py`, `tests/presence.test.ts` |
| Bleak scan on a real adapter with real devices | needs real hardware | `python tools/bluetooth/scan.py -v` |
| Server pushes who/where to every connected app (also to a late one, and when a presence expires) | verified here (real WebSocket + TCP) | `tests/presence.test.ts` |
| App loads the detected place and the person's saved settings before the message starts; shows who/where on every screen | verified here | `tests/bluetooth-context.test.ts`, `npm run e2e:context` |
| Visible override by point-and-hold; choosing a place yourself wins; ignore restores place and settings | verified here (synthetic hand) | `tests/bluetooth-context.test.ts`, `npm run e2e:context` |
| No Bluetooth / no scanner / no server: the app behaves as before | verified here | `npm run e2e:context` |
| Override with a real camera and hand | needs my camera | screens 1-5, 14 |
| FAKE device for demos, labelled in the banner and in every message | verified here | `scan.py --fake` |

## DollarPy demo (branch feat/dollarpy-demo)
| Item | Status | Evidence |
| --- | --- | --- |
| Movement cut out of a fingertip path with the web app's numbers; templates; classification with the real `dollarpy` package | verified here (generated paths) | `tools/dollarpy/test_dollarpy.py` |
| MediaPipe hand tracker (Python) returns 21 landmarks | verified here (3 still photographs of hands) and finds nothing in a blank picture | `test_real_mediapipe_tracker_...`, one manual run |
| `letter` message: strict fields, own rate limit, relayed to apps, not stored or logged | verified here (real TCP + WebSocket) | `tests/letter-relay.test.ts` |
| App offers the letter and adds it by point-and-hold; labelled simulated; ignored outside the alphabet | verified here (synthetic hand) | `tests/letter-relay.test.ts`, `npm run e2e:context` |
| MediaPipe Pose, the twelve Lab 5 landmarks (11-20, 23, 24; x and y), one stroke each with its whole trajectory, plus the hand fingertip as one extra stroke; optional (`--no-pose`), default on; template file v2, v1 still loads | verified here (generated arm; the real pose tracker on one still photograph of a person and on a blank picture) | `tools/dollarpy/test_dollarpy.py` |
| Whether the pose improves recognition (the weighting is dollarpy's own resampling of the cloud, a guess) | not met | needs real recordings: compare `--pose` with `--no-pose` |
| Recording and live classification from a webcam | needs real hardware | `record_templates.py`, `classify_live.py` |
| Recognition accuracy on real moving letters | not met | no recorded templates; `--simulate` scores mean nothing |
| Moving letters of ArSL | not met | `arsl.json` lists no moving letters (its two dynamic classes are the dynamic controls `ctl_delete` and `ctl_cancel`); the team must decide them |

## Phase 5 (picture cards; no detector)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Card list and detector classes in one data file shared by app and Python | 5 | verified here | `tests/cards.test.ts`, `ml/tests/test_cards.py` |
| YOLO output decoding, letterbox, NMS, shape errors | 5 | verified here (made-up tensors) | `tests/cards.test.ts` |
| SORT tracker: Kalman + Hungarian, id kept, gap, class vote, speed | 5 | verified here (synthetic boxes) | `tests/cards.test.ts` |
| Hold-to-add: hold, no repeat, passing card ignored, other place's card, largest card, screen reset | 5 | verified here | `tests/cards.test.ts`, `npm run e2e:cards` |
| ONNX Runtime Web loads and runs a model in Chromium, through decode, SORT and the state machine | 5 | verified here with a TEST-ONLY model that always says "Doctor" | `npm run e2e:cards` |
| Honest notices: no detector / broken / test model / card from another place | 5 | verified here | `src/cards/CardNotice.tsx`, e2e |
| Label checker, export and ONNX checker scripts | 5 | verified here (made-up folders, fixture) | `npm run ml:test` |
| Printable card sheet `/?cards=print` | 5 | verified here (renders); printing needs my printer | `/?cards=print` |
| Card detector finds real printed cards; accuracy; speed in the browser | 5 | not met | no model, no photos. Procedure: `docs/CARDS.md` |
| Hold time / speed limits feel right with a real card | 5 | needs my camera | `CARD` in `src/cards/controller.ts` |

## Phase 6 (sentence server)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Safety rule: chosen words kept, no added facts / negations / links, length limits | 6 | verified here | `tests/validate.test.ts` |
| The offline builder obeys the rule for every pack and wording (found and fixed a dropped "Hello") | 6 | verified here | `tests/validate.test.ts` |
| Protocol parsing, size / rate limits (bad messages count), origin allow-list | 6 | verified here | `tests/server.test.ts` |
| Server over a real WebSocket and a real TCP socket (lab style, plus a Python client) | 6 | verified here | `tests/server.test.ts`, manual `server/examples/client.py` |
| Fallback to offline rules: bad / slow / failing / repeating / missing model, reason in `note`, no words in logs | 6 | verified here (fake model) | `tests/server.test.ts` |
| Anthropic request format and key handling | 6 | verified here with a fake HTTP client | `tests/server.test.ts` |
| App uses the server sentence only if it passes the rule (again in browser and machine), ignores stale / hostile / far-away servers; study mode ignores it | 6 | verified here | `tests/sentenceClient.test.ts`, `npm run e2e:server` |
| The language model itself: sentences are good, prompt works with the live API, model name valid | 6 | not met | no API key here; try with a key |
| Latency of the real model | 6 | not met | not measured |

## Phase 7 (final study logger, accessibility audit, performance tooling)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Study: background questions and consent before the first task; session record (device, settings, build); camera speed per trial; CSV for scores, profile and session | 7 | verified here | `tests/study.test.ts`, `npm run e2e:study` |
| Study: analysis script (paired Wilcoxon exact + normal, effect size, sign test, warnings for few participants / mixed builds / headless data) | 7 | verified here (made-up exports; p-values against brute force and scipy) | `npm run ml:test` |
| Axe (WCAG 2.0/2.1 A and AA + best practices): no violation on 14 screens x 3 display settings, live mode, study pages, collection page, card sheet | 7 | verified here | `npm run axe` (62 pages / states). Found and fixed: heading order on screens 6 to 10, landmarks and hidden app under full-page forms, scrollable card sheet |
| Real screen reader (NVDA / VoiceOver) | 7 | needs my screen reader | automated rules find only part of the problems |
| Performance recording tool (`/?perf=1`): fps, worst second, stalls, model time, own-code time, long tasks, environment; mock recordings labelled | 7 | verified here (summary maths) | `tests/perf.test.ts` |
| fps, latency, model time of the real pipeline | 7 | **needs my camera** | `docs/PERF.md`. No such number exists yet |
| Cost of our own code per frame | 7 | measurable here, not quoted | `npm run bench` |
| One command runs every check | 7 | verified here | `npm run verify` |
| What is left and what only I can do | 7 | done | `docs/WHATS_LEFT.md` |

## Survey update (review fixes)
| Item | Phase | Status | Evidence |
| --- | --- | --- | --- |
| SUS (10 statements, published wording) scored 0-100, shown in the survey and exported in the scores CSV; two reverse-worded items flipped before averaging; identical wording for both methods | 7 | verified here (scoring against a hand-worked example; no statement names a method) | `tests/study.test.ts` |
| Analysis: SUS row, careless-answer flags (identical answers, contradicting reverse items), `--exclude-flagged` | 7 | verified here (made-up exports) | `npm run ml:test` |
| SUS results on real participants | 7 | not met | no study run yet |

## Flow-audit blockers (branch fix/flow-blockers)
| Item | Status | Evidence |
| --- | --- | --- |
| Every `var(--s-N)` used is defined (icons on 04, 05, 08 no longer fill their box; "We lost your hand" is visible) | verified here | `tests/tokens.test.ts`, `npm run compare` 04/05/08 |
| Screen 11: "Add a card" / "Spell more" by point-and-hold, words kept, back to 11 | verified here (synthetic hand) | `npm run e2e` |
| Screen 08: only "Bring your hand back" is offered; after 10 s of camera time the screen says what to check | verified here (synthetic frames) | `npm run e2e` |
| Hand-lost screen has a second way out | not met | every exit needs a hand (gesture-only app) |

## ArSL controls: static and dynamic (branch feat/arsl-controls)
| Item | Status | Evidence |
| --- | --- | --- |
| `arsl.json` controls space, done (static, classified like letters) and delete, cancel (dynamic, $1 on the index-fingertip path); parsed the same by the app and the Python tools; the split is a first decision recorded in `todo` | verified here | `tests/arsl-control-classes.test.ts`, `ml/tests/test_controls.py` |
| A control class acts like the same hand gesture (SPACE, YES, DELETE, NO) from any spelling state, with its own shorter hold for static ones and a $1 score setting for dynamic ones | verified here (synthetic hands, fake recognisers) | `tests/arsl-control-classes.test.ts` |
| Collection page: Controls section (four buttons, static / dynamic), every take carries `person` = the signer code; takes stay out of git | verified here | `npm run e2e:collect`, `tests/arsl-control-classes.test.ts` |
| `evaluate.py`: leave-one-person-out on controls together with the letters, confusion with letters and with `none`, false triggers from `none` takes (static: model frames; dynamic: $1 with the app's gate), counts only | verified here (generated recordings) | `ml/tests/test_controls.py` |
| Overlay and log show, for every frame, who decided (old rule gesture / control class / $1 template / letter model), what and the score | verified here | `tests/arsl-control-classes.test.ts` |
| Priority kept: a rule gesture stops model controls and letters, a command frame sends no model event; old gesture hold times unchanged (asserted) | verified here | `tests/arsl-control-classes.test.ts` |
| Whether static / dynamic controls work better than the old gestures for ArSL signers; which shapes and strokes; recordings; the right thresholds | not met | needs recordings from several people and a camera: `docs/CONTROLS.md`, `docs/KNOWN_ISSUES.md` #23 |

## Letter gating after the first camera test (branch feat/letter-gating)
| Item | Status | Evidence |
| --- | --- | --- |
| Debug overlay behind `?letterdebug=1`: state, top 3 with confidence, hand speed against its limit, still counter, hold, cooldown, control gesture; editable settings; CSV log download (git-ignored) | verified here (rendered markup, log format) | `tests/letter-gating.test.ts` (1) |
| Motion gating: nothing is classified while the hand moves or before N still frames; same letter for the hold time; after a letter the hand must change / move / leave and a cooldown passes | verified here (synthetic hands) | `tests/letter-gating.test.ts` (2) |
| Command priority: a control gesture, a command sent, the pointer or a posing hand in the command zone stop letters, also for a hold-off after; one frame never sends a command and a letter | verified here | `tests/letter-gating.test.ts` (3) |
| One tone + one vibration per written letter, minimum gap, switch on screen 14 ("Read aloud" / "Sounds only" / "Silent"); the spoken guess tip at most every 2 s | verified here (fake output); not tried on a device | `tests/letter-gating.test.ts` (4) |
| `none` class: collection mode records moving / relaxed / command-zone / other takes; tools train it; a `none` answer, low confidence or small margin is shown as nothing | verified here | `tests/none-class.test.ts`, `tests/letter-gating.test.ts` (5), `ml/tests/test_none_class.py` |
| Confidence, margin, hold, speed limit, still frames, cooldown, release and command hold-off are settings per model type and alphabet, saved from the panel | verified here | `tests/letter-gating.test.ts` (6) |
| Whether any of this stops the noise with real hands; the right values; recorded `none` takes; a retrained model with `none` | not met | needs my camera and recordings: `docs/KNOWN_ISSUES.md` #20-#22 |

## ArSL stage 2: model commands, calibration, credits, helper words (branch feat/arsl-models-calibration)
| Item | Status | Evidence |
| --- | --- | --- |
| One documented command per ArSL model file (`ml/export_mlp.py` -> `letters-arsl-mlp.json`, `ml/train_knn.py` -> `letters-arsl-knn.json`) and `ml/export_arsl.py` for both: same alphabet file, same class order (checked), same seed gives the same models, synthetic refused, no data written | verified here (generated hands) | `ml/tests/test_arsl_export.py` |
| The browser loader accepts both files exactly as the exporters write them and rejects a mismatched alphabet | verified here (generated fixtures in `tests/fixtures/arsl/`, not a model) | `tests/arsl-models.test.ts` |
| `ml/calibrate.py`: precision and coverage at several thresholds, k-NN vote share and MLP softmax in separate tables, from leave-one-person-out or `--train/--test` predictions; chooses and changes no threshold; no person id in its output | verified here (generated hands) | `ml/tests/test_calibration.py` |
| The calibration numbers for the real ArSL data | not met | run `ml/calibrate.py` on your machine, quote only its report |
| `LETTER` thresholds chosen for the ArSL models | not met | needs a real model, its calibration table and a camera |
| CC BY 4.0 credit for ArSL21L (and ASLAD, test-only) in `docs/CREDITS.md` and the About text on the help screen (13) | verified here; the full dataset citations still have to be pasted (`TODO(Youssef)` in `docs/CREDITS.md`) | `tests/credits.test.ts` |
| Arabic helper-word list (written by us, `docs/ARABIC_WORDS.md`) used by the validator in the browser and on the server, and given to the language model | verified here | `tests/arabic-words.test.ts`, `tests/arsl-server.test.ts` |
| UI note that read-aloud is English only (share screen 12, voice setting 14): shown only while no Arabic voice is installed (PR #24 changed it from "always with ArSL") | verified here (rendered markup, fake voices) | `tests/arsl-screens.test.ts`, `tests/speech-voice.test.ts` |
| An Arabic dictionary / spelling help, grammar | not met | out of scope: `docs/KNOWN_ISSUES.md` #15 |
| Arabic speech: the app speaks with an installed Arabic voice (`ar-EG`, then `ar-SA`, any `ar-*`), never an English voice for Arabic text; letter names are spoken from `spoken` in `arsl.json` where confirmed; string tables per language (`src/output/strings.ts`, PR #24) | verified here (fake voices and synth) | `tests/speech-voice.test.ts`, `tests/strings.test.ts`; how it sounds and which voices a device has: needs my device, `docs/KNOWN_ISSUES.md` #17 |
| `npm run verify` starts npm through the shell on Windows only; a command that cannot start is a FAIL with the real error (and a warning at the start), never a silent 0 s | verified here for Linux and with a Windows-shaped failure (npm missing from the PATH) and a fake `win32` platform; run on a real Windows machine by Youssef on 2026-10-31 (`main` at `de273b5`, 13 of 13 steps, synthetic hands and fake devices only) | `tests/verify-run.test.ts` |
| Camera errors: `NotSupportedError` and any unknown error give a plain, specific message (not available in this browser/page; use localhost or https), one text per error situation in English and Arabic (string table). The camera e2e injects `getUserMedia` errors instead of relying on the browser's own error | verified here (Linux) for 4 injected errors; the Windows failure (Chromium throwing NotSupportedError for both cases) came from the user's machine and **has not been re-run there** | `tests/camera-errors.test.ts`, `tools/e2e/flow.mjs` |
| Bluetooth e2e: the scanner flushes its banner, runs with `PYTHONUNBUFFERED=1`, the launcher waits for the banner (10 s) and uses the shared Python resolver (`tools/lib/python.mjs`); on a `remote-letter` timeout it prints the WebSocket frames, the Python client output and the server output | verified here (Linux, all checks pass); verified on Windows on 2026-10-31 (`main` at `de273b5`, `npm run verify` 13 of 13, reported by Youssef) | `tools/bluetooth/test_ble.py`, `tests/spawn-tool.test.ts` |
| Letters from the dollarpy client: the server logs counts (`letter #N received; sent to K WebSocket clients`, never the letter), `/health` shows `webSocketClients`, a letter that reached no app is held 5 s for the next app that connects (once; a delivered letter is never replayed), and the e2e starts the client only after the app's WebSocket is counted | verified here (Linux: 6 new server tests, `e2e:context` passes); **Windows failure KNOWN_ISSUES #24: fixed, `e2e:context` passes on Windows (`main` at `de273b5`, reported by Youssef); the cause was never proven** | `tests/letter-relay.test.ts`, `tools/e2e/context.mjs` |
| `public/models/*-knn.json` git-ignored (a k-NN file stores real landmark samples); a pre-commit check (`npm run hooks:install`) and a test refuse a staged `*-knn.json` or any file under `ml/data/` / `datasets/` | verified here (scratch repository, real hook) | `tests/forbidden-files.test.ts` |
| Stricter k-NN guard (applies to integration/phase2): every `*-knn.json` is refused, anywhere; the only exception is a file under `tests/fixtures/` whose JSON says `synthetic: true` and has at most 200 vectors; same rule in the pre-commit hook, `npm run check:staged` and the test that fails when a forbidden file is tracked; judged by the content in the git index | verified here (scratch repository, real hook, the four cases: allowed fixture, fixture without the flag, public/models, more than 200 vectors) | `tests/forbidden-files.test.ts` |
| `ml/calibrate.py`: `--augment` defaults to the shipped `all`, names optional, hint when `--alphabet` is missing, rows that repeat the row above are marked | verified here | `ml/tests/test_calibration.py` |
| Arabic helper list has no duplicate | verified here | `tests/arabic-words.test.ts` |

## ArSL in the web app, stage 1 (branch feat/arsl-app)
| Item | Status | Evidence |
| --- | --- | --- |
| Spelling screens and the letter buffer map a class id to its glyph with the alphabet file (`config/alphabets/*.json`), not the first character | verified here | `tests/arsl-app.test.ts` |
| A glyph that is not confirmed (`display` null, or the class is in a `todo` question) is shown as the Latin class id between marks, dashed, and flagged unconfirmed; no Arabic letter is guessed | verified here | `tests/arsl-app.test.ts` |
| Alphabet selector (English = ASL, Arabic = ArSL) on screen 03, saved with the other settings; the loader reads `letters-arsl-{mlp,knn}.json` for ArSL and the old names for ASL; a model with another alphabet's letters is refused | verified here (fake files) | `tests/arsl-app.test.ts`, `npm run e2e` |
| The study CSV names the alphabet (`alphabet` column in trials, camera trials only, and in the session file) | verified here | `tests/arsl-app.test.ts` |
| Sentence line right to left (`dir="rtl"`, `lang="ar"`) with ArSL; the rest of the screen stays left to right | verified here (rendered markup); not looked at in a browser by me | `tests/arsl-app.test.ts`, `tests/arsl-screens.test.ts` |
| Space / Delete / Cancel / Done classes only when the alphabet file lists them under `controls` (ASL lists none; ArSL lists four since feat/arsl-controls; there are no control recordings and no model with these classes yet) | verified here (the parsing and the acting, with synthetic hands); the controls themselves not met | `tests/arsl-controls.test.ts`, `tests/arsl-app.test.ts` |
| Sentence server with ArSL: English-only checks skipped, length / words / sentences / links / characters / chosen words / rate limit kept; browser checks again | verified here (fake model) | `tests/arsl-server.test.ts`, `tests/arsl-app.test.ts`; limits of this: `docs/KNOWN_ISSUES.md` #15 |
| An ArSL model, its accuracy, the `LETTER` thresholds for it, the Arabic word list, the Arabic read-aloud voice, the layout of Arabic text on every screen size | not met | no model in `public/models/`; `docs/KNOWN_ISSUES.md` #16-#19 |

## Evaluation guards, neural-network browser model (branch feat/mlp-and-eval-guards)
| Item | Status | Evidence |
| --- | --- | --- |
| Leave-one-source/session-out refused when a held-out group has classes the training side lacks; `--shared-classes` restricts and says so | verified here (generated groups) | `ml/tests/test_eval_guards.py` |
| `ml/results_md.py` removes / lists sections of `docs/MODEL_RESULTS.md`; the repo copy has no results (numbers live in the files you ran on your machine) | verified here | `ml/tests/test_eval_guards.py` |
| `--train A --test B`: accuracy on separate recordings, never trained on (swapped-label canary gives 0%) | verified here (generated takes) | `ml/tests/test_eval_guards.py` |
| `--strip-class-suffix` imports ASLAD `haa+`-style classes as the base class, off by default | verified here | `ml/tests/test_arsl_datasets.py` |
| `letters-mlp.json`: TypeScript forward pass equals the Python one on the same inputs; broken/missing falls back to k-NN | verified here (golden file, fake fetch) | `tests/mlp.test.ts`, `ml/tests/test_mlp_model.py` |
| `ml/export_mlp.py` trains on all takes, no accuracy in its report | verified here (generated takes) | `ml/tests/test_mlp_model.py` |
| Accuracy / speed of the network in the browser; `LETTER` thresholds for softmax confidence | needs my camera | thresholds were set for k-NN and not retuned |
| `pytest` pinned `>=8,<9` in `ml/requirements.txt` | verified here | file |

## ArSL datasets (branch feat/arsl-datasets)
| Item | Status | Evidence |
| --- | --- | --- |
| `import_images.py` reads a flat folder (`--label-regex`, `--person-regex`, `--age-regex`) without moving files; persons under 18 are marked, the age is not stored | verified here (generated file names like `1001_46_F_ain_0.jpg`) | `ml/tests/test_arsl_datasets.py` |
| `import_landmarks_csv.py`: layout chosen by you and measured, class from a file-name column / a class column / a numeric column with names, `--source` tag and never a person, classes outside the alphabet skipped and counted | verified here (generated CSV in the described shape) | `ml/tests/test_arsl_datasets.py` |
| The importer handles ArSL_dataset.csv (`;`, header `Sign;x0;y0;...`, 90 columns, 42 xy coordinates after `Sign`) and the ASLAD-96K CSV (no real header, 63 interleaved xyz, 26 angles, number, image name) exactly as described; `--delimiter`, `--skip-rows`, `--header no`, columns by index, `--decimal-comma` | verified here (generated files of those shapes) | `ml/tests/test_arsl_datasets.py` |
| ArSL_dataset class names mapped to the ArSL21L ids where the Arabic letter is certain from the name (21 of 31); the uncertain ones are in `todo`, and Space / Delete / Finish are skipped with their row counts reported | verified here | `ml/tests/test_arsl_datasets.py` |
| The real files' coordinate frame, picture size and layout check on the real rows | needs my data | the importer prints what it measured and assumed |
| `arsl.json`: the 32 ArSL21L class names as ids, aliases, `reviewed: false`, the ambiguous Arabic mappings listed as TODO and not guessed | verified here (it loads and resolves) | `ml/tests/test_arsl_datasets.py` |
| Arabic letters for ta/taa/toot, ha/haa, ya/yaa (and dha/dhad, al/la) | not met | the team decides: `todo` in `config/alphabets/arsl.json` |
| Evaluation by person for ArSL21L; persons under 18 only as a count, no per-person result or id in any report | verified here (generated persons) | `ml/tests/test_arsl_datasets.py` |
| Accuracy on ArSL21L / ASLAD / ArSL_dataset.csv | not met | run `ml/evaluate.py` on your machine; `docs/MODEL_RESULTS.md` is filled only by it |
| ArSL in the web app (labels that are names, Arabic display, word list, right to left) | not met | the spelling screens write the first character of a label |

## Profile colours: different content for a different user profile (branch feat/profile-theme)
Added to the Phase II criteria by the team: "provide different content according to the user profile (male: blue and green pages, female: pink pages)".

| Item | Status | Evidence |
| --- | --- | --- |
| Screen 03 asks a third question, "Your profile (sets the page colours)": Male / Female / Not set, by point-and-hold like the other two; the pages change at once | verified here (synthetic events) | `tests/profile-theme.test.ts`, screenshots in the PR |
| `Settings.gender` (`unset` default) is saved with the other settings and in a Bluetooth person's profile; an unknown stored value falls back to "not set" | verified here | `tests/profile-theme.test.ts`, `tests/settings.test.ts`, `tests/profile-persist.test.ts` |
| Page colours: `data-theme` on `<html>` (`standard` / `blue` / `pink`) swaps the page background and the accent family in `tokens.css`; high contrast always wins | verified here | `tests/contrast.test.ts` (every accent text >= 4.5:1 on white, on the page and on its tint; white on the accent; body text on the tinted page) |
| Bluetooth: `"gender"` on a device with a userId in `devices.json` (or `--fake sara:Clinic:female`) is sent with the presence; the server checks it (male, female or nothing, only with a user) and pushes it; the app uses it for a person seen for the first time, a saved profile wins, "ignore" puts the colours back, nothing changes once the message has started | verified here (FAKE device, real TCP/WebSocket in the tests) | `tools/bluetooth/test_ble.py` (5 new), `tests/profile-theme.test.ts`, `tests/presence.test.ts` |
| Layout: Normal and Large text still never scroll; Extra large stays at the known 20 (KNOWN_ISSUES #3) | verified here | `npm run layout` (84 screens per size: normal 0, large 0, xlarge 20) |
| Figma: screen 03 and screen 12 in all three profiles, drawn from the running app, plus the colour variables | done in a separate file (the team file is view-only for this account): https://www.figma.com/design/oBk8Xo9wJL2Uj9dyOUQd0h ; `tools/figma/theme-recolour.js` makes male and female copies of the 13 original frames once someone with edit access runs it | |
| Real camera, real Bluetooth device | needs my camera / needs real hardware | |

## Lab 4 threads (branch feat/lab4-threads)
| Item | Status | Evidence |
| --- | --- | --- |
| The live dollarpy client reads the camera on its own thread and keeps only the newest picture (lock + condition); skipped pictures are counted | verified here (fake camera) | `tools/dollarpy/test_threads.py` |
| Recognised letters are sent by a worker thread from a bounded queue (producer/consumer), in order; the camera loop never waits for the network; a full queue drops and counts the newest; errors are reported on the worker | verified here (fake link and a real TCP socket) | `tools/dollarpy/test_threads.py` |
| With a real webcam | needs my camera | |

## Phase II documents (branch docs/phase2-submission)
| Item | Status | Evidence |
| --- | --- | --- |
| Scenario and PACT in the repo | written (copied from the Phase I report, with Phase II additions) | `docs/phase1/SCENARIO_AND_PACT.md` |
| Needs survey with draft, problem and final wording | written (from the Phase I report) | `docs/phase1/SURVEY_PHASE1.md` |
| Critical analysis of the study survey against the Lab 3 rules, with recommended fixes | written; the fixes are a team decision, the code is unchanged | `docs/SURVEY_CRITIQUE.md` |
| Every grading row with where it is, what to show and its status; team, links, lab coverage, demo on the day | written | `docs/PHASE2_SUBMISSION.md` |
| Kaggle notebooks for the ArSL and ASL letter models | pipeline-tested with generated hands; not run on Kaggle | `notebooks/kaggle/` |
| Trello link, the tenth point, which techniques are compared | not met (team / TA) | `docs/PHASE2_SUBMISSION.md` |


## Real-hardware guide (2026-11-02)
- `docs/REAL_HARDWARE.md`: step-by-step procedure and evidence list for the real Bluetooth, context and DollarPy demo (Youssef: the FAKE demo is not accepted for Phase II). Status: **written, needs my hardware**; nothing in it has been run on a real adapter, band or webcam.
- `docs/AGENT_HANDOFF.md`: state of the repo and the open work for any coding agent.

## Kaggle runs of 2026-11-02 (branch docs/record-kaggle-runs)
| Item | Status | Evidence |
| --- | --- | --- |
| ArSL letter models re-trained and re-evaluated on Kaggle (same scripts, commit `c88ee4e`): k-NN identical to the first run, MLP differs in the last digit | verified (image data, leave-one-person-out), **not a webcam result** | `docs/MODEL_RESULTS.md` (three sections), `notebooks/kaggle/signscribe-arsl-output/RUN_INFO.json` |
| English / ASL letter model trained for the first time (experimental) | trained, **weak and not ready**; the three signers were inferred from file numbers; most closed-hand pictures had no hand found | `docs/MODEL_RESULTS.md`, `notebooks/kaggle/signscribe-asl-output/` |
| Either model on a real webcam | **needs my camera** | `docs/PHASE2_CHECKLIST.md` |

## Arabic MLP in the app (branch feat/ship-arsl-mlp)
| Item | Status | Evidence |
| --- | --- | --- |
| `public/models/letters-arsl-mlp.json` is loaded by the app for Arabic | verified here (validated by `ml/validate_model.py`; not synthetic; `npm run check` 896 tests and `npm run verify` green with the file present) | `tests/models-guard.test.ts`, `docs/MODEL_HANDOFF.md` decision log |
| Arabic spelling on a real camera with this model | **needs my camera** | `docs/PHASE2_CHECKLIST.md` |

## One command, one action (branch fix/command-repeat)
| Item | Status | Evidence |
| --- | --- | --- |
| A fist the camera loses for a moment no longer deletes several letters | verified here with synthetic hands (the camera dropout is simulated); **needs my camera** | `tests/controller.test.ts`, `docs/PHASE2.md` |

## Only the signing hand writes letters (branch fix/signing-hand-only)
| Item | Status | Evidence |
| --- | --- | --- |
| The hand that is not the signing hand never writes a letter, also outside the command zone | verified here with synthetic hands; **needs my camera** | `tests/letter-gating.test.ts` (2b), `docs/PHASE2.md` |

## Open palm held 0.8 s (branch fix/space-hold)
| Item | Status | Evidence |
| --- | --- | --- |
| SPACE needs the open palm for 0.8 s (was 0.5 s) | verified here with synthetic hands (timing only); **needs my camera** to see fewer false spaces | `tests/controller.test.ts`, `docs/PHASE2.md` |

## Profile colours across the system, and the comfort screen at big text (branch fix/profile-colours-and-comfort-layout)
| Item | Status | Evidence |
| --- | --- | --- |
| Male = blue pages with a green second accent (tick on a chosen tile, "Suggested" tag, line under the top bar); female = pink; not set = standard. The change is immediate (no reload) | verified here in a browser (dev panel buttons, screenshots); text colours keep >= 4.5:1 | `tests/contrast.test.ts`, `tests/comfort-layout.test.ts`, `src/styles/tokens.css` |
| Screen 14 "Make it comfortable": words stay inside their tiles at Normal, Large and Extra large, 1280x720 to 1920x1080 | verified here (layout measured in a browser: no tile spills, nothing under the top bar or the footer); `npm run layout` Extra large overflow went from 20 to 14 (screens 7, 11, 13 remain, KNOWN_ISSUES #3) | `tests/comfort-layout.test.ts`, `docs/KNOWN_ISSUES.md` |
| How it looks to a person on a real screen and a real camera | **needs my camera** | `docs/PHASE2_CHECKLIST.md` |

## Extra-large text layout fixed (2026-11-03)
- Screens 7, 11 and 13 no longer overflow at Extra large (150 %): explanatory text is hidden at that size only (screen 13 lede and tags, screen 11 "how to answer" lines and source note, screen 7 hint notes); the actions stay. `npm run layout`: Normal 0, Large 0, Extra large 0 of 84 each (verified here, synthetic screens; needs my screen to confirm). The layout step now fails on any size.
- Screen 13 copy: the Space hold time is read from `HOLD.open` (0.8 s, was a stale 0.5 s) and the false "Undo is offered" tag is now "One letter at a time". KNOWN_ISSUES #3 and #12 closed.

## Profile colours also under High contrast (2026-11-03)
- Youssef reported that choosing Male / Female did nothing. Cause: with "High contrast" on, the profile colours were switched off by design. Now High contrast stays black on white, but the accents follow the profile (dark blue + dark green for male, dark pink for female; each >= 7:1 on white, `tests/contrast.test.ts`). Checked in a browser here by reading the computed `--teal` and `--bg` for 2 contrast settings x 3 profiles. Needs my screen to confirm how it looks.

## "Bluetooth found" is spoken once (2026-11-03)
- Youssef's real-phone test: the page said "Bluetooth found youssef" again with every letter. Cause: the chip is inside every screen's top bar and the spelling flow changes screen with each letter, so announce-on-mount spoke it every time. Now `src/ui/detectedAnnounce.ts` keeps the last announced text outside the component: said once per detection, again only for a different person/place or after the person was lost and came back. `tests/detected-announce.test.ts` (4 tests) and `npm run e2e:context` pass here; needs my phone and screen to confirm the voice is quiet.

## Faster Bluetooth checks (2026-11-03)
- Youssef's real-phone test: closing the advertiser still showed "found" after a refresh, and opening it again took very long. Defaults in `tools/bluetooth/ble_logic.py` and `devices.example.json` are now a check every 5 s (scan 3 s + pause 2 s), `confirm_scans` 2, `lost_after_scans` 2: found after about 10 s, forgotten after about 10 s (by the numbers; **needs my phone to measure the real seconds**). A copy of `devices.json` made earlier keeps its own `scan` block and must be edited by hand. "Bluetooth found" is spoken once per detection (previous section), again for a different person or after the person was lost and came back. `pytest tools/bluetooth` passes here (35 tests).

## Bluetooth, real hardware: person device (2026-11-03)
**Verified on real hardware (one person device).** Evidence, no addresses:
- Computer: Windows laptop with its own Bluetooth adapter; scanner `tools/bluetooth/scan.py` with Bleak, **no FAKE**.
- Device: an Android phone (OPPO K11 5G) advertising through the nRF Connect Advertiser (legacy advertising, Adv. Extension off). The name `SS-YOUSSEF` is the phone's own Bluetooth name (the Local Name record takes the system name, not the app's display name). Matched with `name_prefix` in `devices.json`.
- Found: the scanner printed `user yes` and the web app showed `Bluetooth: youssef` without "(demo device)".
- Lost: closing the advertiser, or walking away with the phone, made the presence disappear. Coming back brought it back and the app said it again.
- Not measured: the seconds from switching on to found and from switching off to lost (Youssef did not time them). Not tried yet: a place device (`SS-CLINIC`), a second person, and the DollarPy part.
- Two things found on the way and fixed: a leftover FAKE scanner overwrote the real presence (server keeps only the last message; stop every `--fake` process), and the announcement was repeated on every screen change.

## English letter model shipped (2026-11-03)
- `public/models/letters-mlp.json` (weights only, no pictures or landmarks): the MLP from the EWU + ASL-HG run (`notebooks/kaggle/signscribe-asl-letters-merge/`, dataset sha256 `2aeac81a780b7277`, 24 static letters A-Y without J, 13 signers). Its labels equal `config/alphabets/asl.json` `static`; `ml/validate_model.py` says OK; in a browser the English setting now loads `letters-mlp.json` (it was `letters-arsl-mlp.json` for Arabic only before) and the "no letter model" notice is gone. `npm run check` and `npm run e2e` (49) pass here.
- Its numbers (leave-one-person-out on dataset PICTURES) are in `notebooks/kaggle/signscribe-asl-letters-merge/MODEL_RESULTS.md`, not yet in `docs/MODEL_RESULTS.md`. **Not measured on a webcam: needs my camera.** The `LETTER` thresholds are the MLP defaults, never tuned on a camera. J and Z are moving letters (DollarPy), not in this model.
## Remote (DollarPy) letters follow the chosen alphabet (2026-11-03)
- Youssef saw "J" and "Z" offered while spelling Arabic. Cause: the letters pushed by the DollarPy client were checked against the alphabet the page was built with (English unless the address says `?alphabet=`), not the alphabet chosen on screen 03, so a simulated J passed. Now `ContextBridge` hands `receiveLetter` the labels of the alphabet chosen now; for Arabic there are no moving letters, so none passes. `tests/remote-letter.test.ts` covers it (verified here). A leftover `npm run demo` (simulated DollarPy) was probably still running on his computer; it must be stopped for a real run.

## "Make it comfortable" redesign and small windows (2026-11-03)
- Youssef: the comfort page looked poor and broke at larger text. Screen 14 (`src/screens/S14Comfort.tsx`) now shows the four settings (text size, colours, hold time, speech and sounds) as titled cards in a 2 x 2 grid (columns 7 + 5 of 12, so the card with more choices gets more room), left-aligned card titles, smaller option titles (new `xs` size in `Tile`), the tick moved to the corner so it does not cover a title. The explaining sentence still goes at Extra large. Labels shortened so they stay on one or two lines: Auto, Voice and ticks, Ticks no voice. Checked here with screenshots at 1280x720 for Normal, Large and Extra large; `npm run layout` result for 1280x720 and up is in the run log below.
- Small windows: `--u` may now go down to 0.5 px (was 0.8), below 1100 px width or 680 px height the content scrolls inside the main area (top bar and hint bar stay), and at phone width the top bar keeps only the step numbers (the words stay for screen readers). `npm run layout` now also fails if any screen pushes the page sideways at 1024x768, 800x600, 768x1024, 390x844, 844x390 and 360x640. **Verified here only with a desktop browser at those window sizes. Not tried on a real phone or tablet, and pointing by hand cannot scroll, so these sizes are readable but not meant for hand-only use: the interface is designed for a landscape screen from 1280x720.**
- Screen 03 (Three quick choices) got the same treatment: tiles have minimum heights instead of fixed ones (the words no longer spill at Large and Extra large), the tick sits on the corner, and at larger text the hand tiles lie flat and the explaining sentence goes at 150 %. Reviewed all 14 screens by screenshot at 1280x720; this was the only screen with words outside their tiles. Left as they are: the lone arrow under the word chips on screen 11, and the top-bar chips wrapping to a second row on screen 10.

## DollarPy templates from video files (2026-11-03)
- New `tools/dollarpy/templates_from_video.py`: turns one video per letter into DollarPy templates with the same MediaPipe tracking and the same movement cutting as the live tool (`--video J=file --video Z=file`, fingertip only). Single-frame flips to the other, resting hand are replaced by the last good frame. Tests in `tools/dollarpy/test_dollarpy.py` (generated frames: one movement is cut, a flickering second hand does not move the path, a hand that really moves away is accepted) pass here.
- Used on the two clips Youssef supplied (`J_Letter.mp4`, `Z_letter.mp4`, 3 s each, another person): one movement found per clip, 18 and 16 jumpy frames replaced; the result is a `templates.json` with one template for J and one for Z. **Not an evaluation:** one take per letter of one person, so the recogniser matching its own template says nothing, and nobody has signed J or Z at a webcam against these templates yet. The paths include lifting the hand into the picture. Needs my camera: run `classify_live.py --no-pose` and draw J and Z.

## classify_live --debug
Added `--debug` (hand seen, speed peak, start threshold) to find why a live run recognises nothing. Needs my camera.

classify_live and record_templates now open the camera through `open_camera` (Windows: DirectShow first, then the default backend, and a real first picture is required). Fixes "the camera gave no picture" on a laptop webcam that opened but never delivered. Needs my camera.

## Web motion model (J, Z)
`tools/dollarpy/export_web_model.py` turns the DollarPy templates into `public/models/motion-dollar.json` (scaled to a 1280x720 picture). The committed file holds one J and one Z from two videos of another signer: it proves the format and the loading, it is NOT an evaluation and needs my camera. Replace it with templates recorded by the team.

`classify_live.py --debug` also prints the picture size and brightness, and `--save-frame x.png` writes one camera picture after 2 s: look at it to see whether the camera gives black, the wrong camera, or a good picture. Needs my camera.

## Phase 4 course part A: gaze, heatmap, adaptive interface, moving signs and body actions
Details and how to measure: docs/GAZE.md. Rows say **verified here** (a test with generated data proves it), **measured on a real camera** (one person so far), or **needs my camera** (not met until measured).

| Item | Status | Tests |
|---|---|---|
| Heatmap tool, reproduces Lab 7 (`tools/gaze/heatmap.py`) | verified here (looked at the picture; peak on the densest point) | `tools/gaze/test_gaze.py` |
| Gaze features, ridge calibration with leave-one-dot-out, TS = Python (golden file) | verified here | `tests/gaze-core.test.ts`, `tools/gaze/test_gaze.py` |
| Calibration walk (settle, collect, retry, fail instead of guessing); accuracy test 9 dots x 3 s with a participant code; `accuracy_table.py` (one row per person) | verified here | `tests/gaze-calib.test.ts`, `tests/gaze-session.test.ts`, `tools/gaze/test_gaze.py` |
| In-app heatmap layer per screen, panel, CSV/PNG export (`/?gaze=1`) | verified here (generated points) | `tests/gaze-heat.test.ts`, `npm run e2e:gaze` |
| Gaze helper 1 "outline" and 2 "still there?" (off by default, five on/off tiles on screen 14, "still there" delay 4/6/10 s) | rules verified here with made-up gaze; **needs my camera** for how they feel | `tests/gaze-rules.test.ts`, `tests/gaze-settings.test.ts`, `npm run e2e:gaze` |
| Eye dot and eye pointer (choose by resting the eyes 1.5 s, 40 px reach, hand wins, opt-in; panel tick boxes on every screen) | verified here (rule, a choice made by a fed estimate in a browser); **needs my camera** for how often it chooses the right button | `tests/gaze-rules.test.ts`, `tests/gaze-settings.test.ts`, `npm run e2e:gaze` |
| Live highlight "You look here most" (after about 10 s on a screen, 4 s, at most every 30 s) | verified here (rule, `hottest()`, the spot in a browser) | `tests/gaze-attention.test.ts`, `npm run e2e:gaze` |
| Adaptive layout between visits (per-button looking time in this browser; next visit: bigger, first in unordered lists, a note that is also the undo; off forgets) | verified here (store, thresholds, a second visit in a browser, undo by point-and-hold) ; **needs my camera** for whether it picks the right buttons for a real person | `tests/gaze-attention.test.ts`, `tests/gaze-settings.test.ts`, `npm run e2e:gaze` |
| Python gaze estimate `run_gaze.py` (video / camera / simulate -> CSV or `gaze` messages) and the `gaze` message through the server to the app | verified here (features = browser by golden file, a simulated path reaching the app's heatmap) ; **needs my camera** on a real face | `tools/gaze/test_gaze.py`, `tests/gaze-message.test.ts`, `npm run e2e:gaze` |
| Gaze error in pixels on a real face (one person, one laptop, 2026-12-16, three sessions) | **measured on a real camera:** 137 to 342 px (median) at the seat of the calibration, about 650 to 1700 px farther and 1140 to 1970 px closer without calibrating again. One person only: not a result about people in general | docs/GAZE.md, panel "Accuracy test" |
| Distance correction (face size at the calibration), "you moved" guard (0.9..1.1), outline reach from the measured error | **measured on a real camera (one person):** the correction helped closer (26-29% less) and hurt farther (15-24% more), so it is **off by default**; the guard's warning appeared. Logic verified here | `tests/gaze-core.test.ts`, `tests/gaze-session.test.ts`, `tests/gaze-rules.test.ts`, `tools/gaze/test_gaze.py`, `npm run e2e:gaze` |
| Gaze error on 3+ people, degrees with measured distances | **needs my camera**, not met until measured | panel "Accuracy test" |
| `action` message (protocol, server relay, rate limit), app maps `wave` to help with a repeat guard and feedback | verified here, over real TCP + WebSocket | `tests/action-relay.test.ts`, `npm run e2e:gaze` |
| Body-action templates, `--actions` recorder, live sender, leave-one-person-out evaluator | verified here with generated paths | `tools/dollarpy/test_dollarpy.py` |
| Wave recognised on a real person | **needs my camera**, no number yet | `evaluate_actions.py`, live tries |
| Moving signs: hold-move-hold cutter (which frames are the sign), same in browser and Python; `segment_video.py` (frames, speed plot, frame strip); recorder and live tool say where the cut was and why a movement was not taken | verified here with made-up tracks (golden file in both languages); **needs my camera** on real J, Z and actions | `tests/motion-segment.test.ts`, `tools/dollarpy/test_dollarpy.py` |
| Heuristic evaluation of S01-S03 (shared duty S2) | draft by inspection in the mock mode (`docs/heuristic/S01-S03.md`, 7 findings); **needs my camera** for the camera pass | |
| Experiment participant (shared duty S1) | **not met**: needs a participant and Person E's protocol | |

### Smart choosing for the eye pointer (2026-12-16)
Why: first camera test, the eye dot followed the eyes but the point jumped and the first version (point must rest on one button 1.5 s) almost never chose. What: `TileChooser` (evidence over time, clear lead needed), button tint that grows with the evidence, `DriftLearner` (offset from where the hand rests), panel tick boxes "smart choosing" and "learn from my hand", a "Show where I look now" button. Verified here: `npm run check` (64 files, 1044 tests), e2e 49/49, e2e:gaze incl. the tint check, layout 84 screens no overflow, axe no violations, all with made-up tracks. Needs my camera: right tile out of 4 with and without smart choosing; whether the offset from the hand helps. Not met: nothing measured on a real face yet.

### More calibration dots and outlier rows (2026-12-16)
Why: more accuracy was asked for after the smart choosing. What: panel choice of 9/16/25 calibration dots (`calibGrid`), outlier rows of each dot thrown away before the fit (`keepIndexes`, median and MAD), the panel and the test report say how many dots and rows were used. Verified here: made-up features only (every size gives a model, wild rows are dropped and counted, report remembers the dot count). Needs my camera: accuracy test after 9, 16 and 25 dots on the same seat. Not met: no accuracy change measured.

### Live mark without a button (2026-12-16)
Why: a user will not press a button, and the most looked-at place can be an empty part of the page. What: tick box "show my marks live (also on empty places)" in the gaze panel replaces the "show now" button; the mark follows the densest place of the last points (`liveHot`) wherever it is; estimates from `run_gaze.py` now also drive the highlight and the mark. Verified here: unit tests (an empty corner is found, the mark moves with the eyes, too few points say nothing) and a browser check where estimates rest in a corner with no button and the mark appears there. Needs my camera: seeing the mark on a real face, and how often it lands on an empty place by mistake.

### Ask when unsure: numbers, then big choices (2026-12-17)
Why: close small buttons cannot be told apart by a guess that is off by 150 to 350 px, and a wrong guess is worse than asking. What: when no button leads clearly the candidates get numbers, then come up big side by side and are picked by looking (`EyeSelector`, `src/gaze/ask.ts`), with a timeout, a "looked away" close, a cooldown, a panel tick box and a counter of how each ask ended. Eyes only. Verified here: unit tests with made-up tracks (clear target unchanged, two and three candidates, pick from the big choices, no pick while the eyes travel, timeout, looked away, cooldown, hand takes over, screen changes) and a browser check where estimates rest between two neighbouring tiles (numbers, big choices, pick by looking at the second). Needs my camera: how often it asks, whether the right big choice is picked first time, whether the times feel right. Not met: nothing measured on a real face.

### 36 calibration dots (2026-12-17)
Why: the eye pointer still needed more accuracy and 25 dots was the most offered. What: a 6x6 option (about 83 s) next to 9, 16 and 25; its six positions per side are 0.10, 0.30, 0.42, 0.58, 0.70, 0.90 so no calibration dot lands on a corner dot of the accuracy test. Verified here: grid shape and the test-dot rule in unit tests, the panel offering the four sizes. Needs my camera: accuracy test after 25 vs 36 dots on the same seat; write only what the report says. Not met: no accuracy change measured.

### Adapt layout: live growth and a shortcut on empty places (2026-12-17)
Why: the adapting was only noticed on one screen, and an empty place that took a lot of the looking was ignored. What: buttons grow live (1.06 to 1.18) on every screen the longer the eyes rest on them; resting time on empty places is kept per cell of the screen and on the next visit a big shortcut for the most looked-at button appears there, with a note that says why and is the way back. Verified here: unit tests with made-up numbers and a browser check (growth, shortcut near the empty corner, covers no button, chosen by point-and-hold). Needs my camera: whether it is noticed, whether the shortcut lands where the eyes really rest, how often it appears for the wrong reason. Not met: nothing measured on a real face.

### Adapt layout: frozen when a screen is entered (2026-12-17)
Why: on the camera test the shortcut did not appear. The profile was frozen only when the app opened, so leaving a screen and coming back showed nothing new until a page reload. What: `gazeStore.freezeFor(screen)` freezes it each time a screen is entered (not while it is used). The comfort tile now says "On: when you come back". Verified here: unit test of the freezing; the browser check still passes. Needs my camera: the shortcut after resting on an empty place, leaving the screen and coming back.

### Adapt layout: chosen while it grows, sooner shortcut, growth limit (2026-12-17)
Why: on the camera test a button grew but was never chosen, the shortcut took too long, and a grown button stuck to its neighbour. What: chooser evidence is relative to the nearest button (growth and choosing now agree); the shortcut needs 3 s / 20% on a place more than 80 px from any button and appears live; growth is limited (20 px a side, inside the window, at least 8 px left to the neighbour, gap shared). Verified here: unit tests (guess 60-150 px away chooses, limits), browser checks (gap to neighbours, live shortcut). Needs my camera: choosing with the real guess, how big the growth feels with the limit. Not met: nothing measured on a real face.

### Adapt layout: no longer switches itself off, "often" badge, easier shortcut (2026-12-18)
Why: on the camera test "adapt layout" kept turning off and the button on top vanished (the undo note was reachable by the eyes), and the shortcut rarely appeared. What: the note is hand-only; buttons the eyes rest on carry an "often" badge; an empty place needs 2 s / 12%. Verified here: browser checks (eyes held on the note for 8 s leave the feature on; the badge shows), unit tests with made-up numbers. Needs my camera: whether it stays on during normal use, how often the badge and shortcut appear. Not met: nothing measured on a real face.

### Adapt layout: bigger growth, numbered badges, shortcut for a favourite card (2026-12-18)
Why: on the camera test the cards hardly grew, the "often" badges had no order, and the shortcut stayed hard to get. What: easier growth thresholds and more room taken from neighbours that do not grow; badges numbered #1, #2 from the most looked at; a card with most of the looking gets the shortcut at the empty place looked at most. Verified here: unit tests with made-up numbers, browser checks (gap to neighbours 8 px, badges in order, shortcut for a favourite card with no empty place looked at). Needs my camera: how big the growth feels, whether the numbers are understood, how often the shortcut appears. Not met: nothing measured on a real face.
## Phase IV shared camera bridge

- **verified here** — generated frames and socket tests in `tests/frame-bridge.test.ts`, `tests/frame-settings.test.ts` and `tools/common/test_frame_source.py` cover subscription, validation, privacy boundaries, opt-in, reset and reading JPEGs in Python.
- **needs my camera** — verify hand tracking and Python consumers together on the demo laptop.

## Phase IV person D

- **verified here** — `tests/face-protocol.test.ts` checks strict face and expression messages, TCP to WebSocket delivery to one tab, separation from Bluetooth and absence of logged labels using synthetic inputs.
- **needs my camera** — real identification, expressions and user interaction during spelling.

- **verified here** — Python tests with generated pixels and vectors cover matching, enrollment consistency, deletion, vote smoothing, separate permissions and evaluation counts. The staged-file check refuses gallery files and face data folders.
- **needs my camera** — Choose the distance cutoff on consented calibration data and collect independent identification and acted-expression counts.
- **verified here** — `tests/face-controls.test.ts` covers consent, Bluetooth conflicts, correction, mid-message protection, recovery, no offers during holds, gesture timing and undo. Chromium with a virtual camera and a Lab 6 sample exercised one browser camera request, local enrollment, identification, expression display, hiding the display, deletion and stop. The temporary gallery was empty afterwards.
- **verified here** — [S10–S12 inspection](heuristic/S10-S12.md) covers seven rules at normal and large sizes. A separate simulated input walkthrough reached the calm offer, larger controls, single letter guess and undo.
- **needs my camera** — Repeat the inspection and record the features on the demo laptop. The Windows dependencies resolved for 64-bit Python 3.11. Runtime checks here used Linux.
- **not met** — No participant session, calibration table from the team, live performance result or review of Person E’s changes is included.
- **verified here** — A fresh-home regression test checks that the private folders first appear after three enrollment samples. A separate CLI test with generated vectors checked cancellation, confirmed deletion and an unknown result afterwards.
## Phase IV, Person E: ANOVA on the study exports (branch phase4/E-anova)
- `ml/analysis/anova_report.py`: one-way repeated-measures ANOVA per measure and mixed ANOVA (technique x order), report + SVG figures. **verified here**: `ml/tests/test_anova_report.py` reproduces the published numbers of two worked examples (Bissonnette: SS 154.08 / 263.82 / 185.92, F(2,14) = 5.80; Wendorf: F(1,3) = 10.667, p = .047, partial eta squared = .780), matches scipy's F distribution and statsmodels `AnovaRM`, and checks that F = t squared for 2 levels.
- Results on real participants: five sessions (2026-12-22/23, three team members and two others), `docs/RESULTS.md`, generated by the script, with the notes on the sessions (`docs/STUDY_SESSIONS.md`, `--notes`). A pilot: only satisfaction is below 0.05 (p = 0.019), and that changes when P01's other run is used.

## Phase IV, Person E: content by context, CRUD (branch phase4/E-content)
- Built-in words per place plus each user's own words: create, read, update, delete, hide a built-in, reorder, undo; rules shared by app and server (`src/content/model.ts`). **verified here**: `tests/content.test.ts`.
- Server store: one JSON file per user under the git-ignored `server/data/content/`, atomic write; messages `content_list`, `content_put`, `content_delete`. **verified here**: `tests/content.test.ts` (restart, isolation, handler), `tools/common/test_content_link.py` (Python client against the real server).
- Offline fallback: localStorage copy + queue of changes sent once when the server is back, no duplicate. **verified here** (`tests/content.test.ts`).
- Gesture panel "My words" (from screen 04) and "Save my words" on screen 11; facilitator editor `/?content=1`. Logic **verified here**; with a real hand: **needs my camera** (E-4 recording).

## Phase IV, Person E: object actions with $P (branch phase4/E-object-actions)
- `src/cards/trackActions.ts`: the centre path of the largest card track, cut by hold-move-hold, matched with $P; swipe right -> review, circle -> add the held card, shake (vertical) -> take the last word back with an undo target on screen 10; same repeat / weak-score rules and feedback line as the other actions. **verified here** on GENERATED paths only (`tests/track-actions.test.ts`: each action once, jitter, swipe left ignored, 60 s still = 0 actions, card brought in moving = nothing, too small / too long dropped, machine mapping and undo).
- 2026-12-22: the movement cutter was rewritten to judge distance in a time window instead of the speed between two updates. With generated boxes at 5 updates a second the first version recognised almost nothing (missed detections, new track ids and box jitter reset it, and x and y had different units). **verified here** on generated paths at 5 updates a second with missed detections; how often real movements are recognised: **needs my camera**.
- The same path with Person C's experimental detector on GENERATED video frames (one Doctor card on a plain background, 1.6 s movements, 12 runs at 4 or 7 updates a second): 11 named correctly, 1 dropped as too small. With the built-in prototypes circle and shake scored 0.15 to 0.60, mostly under the 0.6 limit, so the app would ignore them; with templates taken from the other card size they scored 0.75 to 0.80 at 7 updates a second and less at 4. So record templates first (`/?objects=1`). Not a result about people.
- Recorder and live counter `?objects=1`; its files are read by `tools/dollarpy/evaluate_actions.py` (checked on generated files only).
- Real templates from people, leave-one-person-out table, live hits out of 10, 60 s false triggers: **needs my camera** (and a trained card detector, see docs/CARDS.md).

## Phase IV, Person E: study protocol, script and analysis fixes
- `docs/STUDY.md`: the information sheet says that face, gaze and emotion are off; assignment and imbalance for 5 participants; BAG, WATER and FOOD added as own words before the sessions. `docs/STUDY_SCRIPT.md`: facilitator script. **written**; review by Person D: **not met**.
- `ml/analysis/anova_report.py`: when one laptop ran several people, a session folder now keeps only its own participant (before, everybody in the export was counted as that participant); warns about test-browser data; counts tasks given up. **verified here**: `ml/tests/test_anova_report.py`.
- `tools/dollarpy/evaluate_actions.py` did not start on Python older than 3.12 (a backslash inside an f-string). Fixed. **verified here** by compiling it with Python 3.11.
- Study without keyboard and mouse, `/?study=1&second=eyes` (hand pointing against the eye pointer; in each block only its own technique chooses; calibration and accuracy test in the Study console; the error in px goes into the trials export). **verified here** with synthetic hands and generated eye estimates: `npm run e2e:study-eyes` (17 checks), `tests/study.test.ts`. Whether real people can choose the words by looking: **needs my camera**. It replaces the keyboard comparison decided earlier: needs the OK of the team and the TA.
- Five sessions with participants and `docs/RESULTS.md`: done, with the deviations from the protocol listed in `docs/STUDY_SESSIONS.md`.
- Body actions in the browser, `/?actions=1` (`src/actions/`): records 5 repeats of wave, hand on chest and raise hand with live guidance (hold still, GO, stop, lower the hand), refuses a movement that does not fit its label and says why, compares the people (leave one person out, counts), live test of 10 tries per action and 60 s of sitting. Same movement cutter, $P matcher and file format as `tools/dollarpy/`. **verified here** with generated hands: `tests/actions-guide.test.ts`, `npm run e2e:actions`. Measured on a real webcam, 2026-12-22, 2 people, 5 repeats of each action per person:
  - Leave one person out (2 people, so only 2 folds): wave 10 of 10, hand on chest 10 of 10, raise hand 10 of 10 named correctly; 6 of the 30 (5 waves, 1 hand on chest) were below the live threshold of 0.6, so the live app would have ignored them.
  - Live test by one of the two people, with templates of both, so his own recordings were among them: wave 8 of 10 (2 unknown), hand on chest 7 of 10 (3 not judged: 2 too small, 1 too short), raise hand 10 of 10; 0 false triggers in 60 s of sitting.
  - One person recorded the wave again before the comparison, because his first five differed too much from each other. The recordings are not in git. Two people say very little about others.
- `/?body=1`: the wave opens help in the app itself (one camera, no Python). `classify_live.py` was too slow on one laptop to cut out a wave (it skipped most camera pictures). **verified here** with generated hands (`npm run e2e:actions`); with a real person: **needs my camera**.
- First try of `/?body=1` by a person (screen recording, 2026-12-22): 0 of 2 waves opened help. Both waves took a little over 3 s and the hand went down right after them, but the cutter drops everything longer than 2 s and wants a hold at the end. Now an open hand that changes its sideways direction three times is a wave while it is still moving; $P can only veto it (`WaveWatch`, `src/actions/guide.ts`). Fingertip tracks traced from that recording now fire once per wave (2 of 2), and the 20 recorded chest / raise movements fire nothing: **verified here** by replay; live: **needs my camera**. The 25 of 30 above was measured with the old rule on `/?actions=1`, which did not change.
- Moving letters J and Z: `/?actions=1&letters=1` records and tests them like the body actions, and `/?jz=1` gives the spelling screens these recordings instead of the two examples of `motion-dollar.json` (`src/actions/storage.ts`). Logic **verified here** with generated paths (`tests/actions-guide.test.ts`, `npm run e2e:actions`); with real hands: **needs my camera**.
- Fixed: the letter controller forgot the movement when the spelling screen changed between 06 and 07. A finger held still shows a guess (07) and the first movement of a J or Z closes it (06), so the start of the letter was lost. **verified here** (`tests/actions-guide.test.ts`, fails without the fix).
- Heuristic evaluation of S13 and S14: `docs/heuristic/S13-S14.md`, draft by inspection; the pass with a real hand: **needs my camera**.

## Phase 4 course part C: YOLO picture cards, tracking (Person C)
The frame bridge Person C first built was dropped when this branch was merged: `main` already had Person D's (docs/FRAME_BRIDGE.md). `tools/common/frame_demo.py` now reads that bridge.
Details: docs/FRAME_BRIDGE.md, docs/CARDS.md. Status words: **verified here** (a test with generated data or a fake device proves the logic), **needs my camera** (real webcam, real cards, real laptop), **not met**.

| Item | Check | Status | Evidence |
| --- | --- | --- | --- |
| 12 card classes (Water, Bag, Email, Food removed); fixture model regenerated; study words BAG, WATER, FOOD spell-only | C-9 | **verified here** | `src/data/contexts.json`, `tests/cards.test.ts`, `tests/study.test.ts`, `docs/STUDY.md` note for Person E |
| Real rate on the demo laptop | C-2 | **verified** (real camera, 2026-12-19) | ThinkPad T490, Chrome 159, Integrated Camera: 65 frames in 30.1 s = 2.16 frames/s, 320x180, 0 unreadable (docs/FRAME_BRIDGE.md) | (measured with Person C's own first bridge, since replaced by the one on main: re-measure)
| Closing the tab stops frames, off after reload, no new image files, server log counts only | C-2, C-3 | **verified** (real camera, 2026-12-19, reported by Person C) | screen recording for evidence/C/ still to do |
| Dataset tool: ids remapped by name from the labelling tool, labels checked, split by session, DATASET.md | C-5 prep | **verified here** (made-up folders) | `ml/tests/test_cards.py` |
| Card photos taken and labelled (>= 100 per class, several sessions) | C-5 | **not met** | needs the team: docs/CARDS.md steps 1-4 |
| Detector trained; per-class precision, recall, mAP50 on held-out sessions | C-5 | **not met** | `notebooks/cards/train_cards_colab.ipynb`, `ml/cards/val_report.py` |
| ONNX equals PyTorch | C-4 | **not met** (logic verified here; needs the trained weights) | `ml/cards/check_onnx.py --weights`, `ml/tests/test_cards.py` |
| Live detection, 10 tries per card | C-6 | **needs my camera** | sheet in docs/CARDS.md |
| Tracker at the app's timing: 20 s movement, hand passing over, removal after maxMissed, crossing cards | C-3 | **verified here** (generated boxes) | `tests/card-tracks.test.ts` |
| Dev panel with boxes, id, class, score and an id counter | C-7 | **verified here** (builds, typechecks); **needs my camera** for the 20 s run | `src/dev/CardTracksDebug.tsx` (`?dev=1&tracks=1`, screen 10) |
| Track feed and recorded track file for Person E (`subscribeCardTracks`, `signscribe-card-track` JSON, Python loader) | C-8 | **verified here** | `tests/card-tracks.test.ts`, `tools/common/card_track.py` |
| Card photos, datasets, runs, `*.pt`, card tracks refused by the pre-commit hook | rules | **verified here** | `tests/forbidden-files.test.ts` |

`npm run e2e:context` failed on `main` too (Windows and Linux, 2026-12-19): since the English letter model ships, the synthetic pointing hand left in view after adding the remote letter is read as a letter ("D") and the app correctly moves to screen 07, which the check did not expect. The check now reads screen 06 or 07 (both show the same message) and reads the screen text directly instead of through `locator.textContent()`, which stalled there. Verified here: 3 runs in a row pass. The Card tracks panel is opt-in (`?dev=1&tracks=1`) so the automated checks never run it.

Dev jump `#14` (and any `#n` whose path ends in YES) landed one screen too far under `npm run dev`: React StrictMode ran the replay effect twice, so the last event was sent again. Fixed in `src/app/App.tsx` (the replay runs once per mount); verified here on the dev server: `#14` stays on screen 14 and the camera sharing button works (it did not on `main`).

Stopgap card dataset from one photo per card (`ml/cards/synth_cards.py`, 2026-12-20): **verified here** that the card outline is found in 19 of 19 photos (checked by eye on `check_detection.jpg`) and that 1,963 training and 324 validation pictures are written with exact boxes (`ml/tests/test_cards.py`). Its validation pictures come from the same photos, so any number from it is not a result. Training: not run yet (Colab).

## Accounts by face, saved in Supabase (Sign up / Log in, 2026-12-23)

The first version asked for e-mail and password; Youssef asked for the face only, so both are gone.

| Item | Status | Where |
| --- | --- | --- |
| Two big cards (Sign up, Log in) and "Continue without an account"; off without the `VITE_SUPABASE_*` values and in study/collect mode | **verified here** (synthetic hands) | `npm run e2e:account` |
| Sign up = the Face ID steps (consent, three samples, "That's me"), then an account with an optional name | **verified here** with a fake face worker and a fake service; **needs my camera** for a real face | `src/account/`, `npm run e2e:account` |
| The account follows the face without a reload: another person in front of the camera gets their own account and settings, never during a message | **verified here** with a fake face worker; times (3 s / 6 s) are design choices; **needs my camera** with two people | `npm run e2e:account`, docs/ACCOUNT.md |
| Log in = the face alone ("Welcome, <name>"); an unknown face or a face without an account is told what to do | **verified here** the same way; **needs my camera** | `npm run e2e:account` |
| Expressions run by themselves after log in, the calm card appears by itself and asks first; no switches for face, expressions or calm | **verified here** with a fake face worker; **needs my camera** for real expressions and for the speed of the laptop | `npm run e2e:account`, docs/ACCOUNT.md |
| Real server + real face tool (FaceNet and expression models) together on one public-domain photo: enroll, recognise, expression once a second | **verified here** (2026-12-23, one still picture, no camera) | `tools/face/service.py` |
| Name, settings, place, last screen and "My words" kept per account (own rows only) | **verified here**; the real project was checked too with one test account through its web API (2026-12-23): make, save in all 4 tables, log in again, read back; writing another person's row and reading without a login are refused | `supabase/schema.sql`, `tests/account-*.test.ts` |
| Face vectors and the face ID are never sent to the service | **verified here** (the test reads everything that is sent) | `npm run e2e:account` |
| First sign up and log in with a real face in the app, saved in the real project | **needs my camera** | docs/ACCOUNT.md |
