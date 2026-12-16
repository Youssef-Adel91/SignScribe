# Context-aware service from the scenario

Rubric row: **Applying context awareness service from Scenario (1 pt)**. Owner: Person B (branch `phase4/b-ar-context`).

The scenario is in `docs/phase1/SCENARIO_AND_PACT.md` (concrete scenario, steps 1 to 9, and the Phase II variant with
Bluetooth). Each row below is one rule the app follows because of something in that scenario: which signal it reads, what it
does, where the code is, and the test that proves the logic. **Status** is one of the words of `docs/DONE.md`:
**verified here** (a test proves the logic), **needs hardware** (only a real adapter, band, beacon or camera can show it),
**not met**. "FAKE" means the scanner's simulated device (`scan.py --fake`), which the app always labels "(demo device)".

## The chain

    advertiser (beacon, band, phone with nRF Connect named SS-CLINIC)
      -> tools/bluetooth/scan.py          matches devices.json (git-ignored), confirms over 2 scans, never sends an address
      -> server presence (TCP, port 8788)  server/presence.ts keeps the last presence, forgets it after the time limit
      -> server push (WebSocket, 8787)     src/nlp/contextFeed.ts in the app
      -> src/nlp/ContextBridge.tsx         CONTEXT_DETECTED / CONTEXT_CLEARED machine events
      -> src/state/machine.ts              place, words, cards, sentence style, saved settings, colours
      -> src/ui/DetectedChip.tsx           what was found, "ignore", and the question during the message

## Rules

| # | Scenario step | Context signal | What the app does | Code path | Test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | 3. Context ("Clinic") and the Phase II variant (clinic beacon at the desk) | Bluetooth place beacon (`place` in `devices.json`, for example name prefix `SS-CLINIC`) | Before the message starts (screens 01 to 05 and 14) the detected place is loaded; screen 04 shows it already chosen; the person still confirms with a thumbs up | `tools/bluetooth/scan.py`, `ble_logic.py`; `server/presence.ts`; `src/nlp/contextFeed.ts`; `src/nlp/ContextBridge.tsx`; `machine.ts` `applyDetected` | `tests/bluetooth-context.test.ts` "loads the detected place…"; `tools/bluetooth/test_ble.py::test_names_are_exact_and_prefixes_are_prefixes`; `tests/presence.test.ts` "a presence sent over TCP reaches an app…"; `npm run e2e:context` | **verified here** with a FAKE device. **Needs hardware:** check B-4 (real phone advertising `SS-CLINIC`), not run yet |
| C2 | 3. "the app prepares medical words and picture cards" | the place in use (from C1 or chosen on 04) | The word list used for suggestions (screen 09), the picture-card pack (screen 10) and the sentence style (screen 11) are that place's | `src/nlp/words.ts`, `src/nlp/dictionary.ts`, `src/data/contexts.json`, `src/screens/cardPack.ts`, `src/nlp/sentence.ts` | `tests/dictionary.test.ts` "<place> has at least 60 distinct A-Z words"; `tests/cards.test.ts` "a card from another place is not added…" | **verified here** |
| C3 | Phase II variant: Nour's band, her brother Omar's band | Bluetooth user device (`userId`, optional `gender`) | Before the message starts: that person's saved settings (signing hand, text size, hold time, AR tag…) are loaded; a first-time person gets the page colours from the device list; settings changed while they are there are saved under their id | `machine.ts` `applyDetected`; `src/state/profiles.ts`; `src/state/MachineProvider.tsx` (`Persist`) | `tests/bluetooth-context.test.ts` "…that person's saved settings…"; `tests/profile-theme.test.ts` "a person recognised by Bluetooth for the first time…"; `tests/profile-persist.test.ts` | **verified here** with a FAKE device. **Needs hardware:** a real band |
| C4 | Phase II variant: "she can point at 'Wrong? ignore' to undo it" | the person's own choice (point and hold) | On the setup screens the chip offers "Wrong? Point and hold here to ignore": place and settings go back to what they were, and the same detection is not applied again | `src/ui/DetectedChip.tsx`; `machine.ts` `ignoreDetected` | `tests/bluetooth-context.test.ts` "'ignore' puts the place and settings back…", "'ignore' keeps a place the person chose themselves" | **verified here** |
| C5 | 3. She points at "Clinic" herself | the person's own choice on screen 04 | A place the person chose is never replaced by a detection before the message starts | `machine.ts` `setPlace` (`placeChosen`) | `tests/bluetooth-context.test.ts` "the person choosing a place wins over Bluetooth…" | **verified here** |
| C6 | Visitor with no known device; the advertiser stops or moves away | no device found for `lost_after_scans` scans, or the server presence expires | The chip disappears and the app works exactly as without Bluetooth (manual choice on 04); what was loaded stays | `ble_logic.py` `Smoother`; `server/presence.ts` (expiry); `machine.ts` `clearDetected` | `tests/bluetooth-context.test.ts` "nothing detected leaves what was loaded…", "without Bluetooth nothing changes"; `test_ble.py::test_a_new_value_needs_confirming_scans_and_loss_needs_several_empty_scans`; `tests/presence.test.ts` "…forgets it after the time limit…" | **verified here** with a FAKE device. **Needs hardware:** B-4 "goes back when the advertiser stops" |
| C7 | 4 to 7, while she spells and shows cards: she walks from the clinic desk to the pharmacy counter (a Shop beacon) | Bluetooth place beacon, **after the message started** | **New in Phase 4.** The place is never switched silently. On screens 06/07, 10 and 11 the chip asks "Bluetooth says you are at Shop. Switch from Clinic?" with two point-and-hold answers: "Switch to Shop" (keeps the letters and words; on 11 the sentence is rebuilt) and "Stay at Clinic". A refused place is not asked again in this message. After switching, "Back to Clinic" undoes it. The question is also announced. On 09 the question waits for the next screen; on 12 nothing is asked | `machine.ts` `askSwitch`, `acceptSwitch`, `refuseSwitch`, `undoSwitch`, the `ask` events; `src/ui/DetectedChip.tsx` (`ASK_SCREENS`, `switchQuestion`) | `tests/context-switch.test.ts` (19 cases, including the chip rendered on screen) | **verified here** (logic and chip). **Needs hardware:** B-6 on a real camera with a real advertiser |
| C8 | 2. "It says the distance is a bit far"; Context in PACT: dim light or a window behind | camera brightness and palm size, while the app is in use | Light and distance advice appears after the problem lasts, and goes away only after it has been fine for a while | `src/vision/context.ts` (`ContextSensor`), `src/vision/ContextNotice.tsx` | `tests/context.test.ts` | **verified here** on synthetic values. **Needs hardware:** a real camera (`docs/PHASE2_CHECKLIST.md`) |
| C9 | 9. "her hand leaves the frame… keeps her letters" | no hand in the frame | Screen 08 overlay; letters and words are kept; spelling goes on when the hand is back | `src/vision/controller.ts` (`HAND_LOST` / `HAND_BACK`), `machine.ts` overlays | `tests/machine.test.ts` "help and hand lost overlays work over it and return to it"; `npm run e2e` "hand back: 08 -> 06, message kept" | **verified here** (synthetic hands) |
| C10 | 8. Share, then the next person (Omar uses the same kiosk later) | the end of a message | "ignore", the place choice and any open question about a place are forgotten, so the next person starts fresh | `machine.ts` `resetSession`, `clearMessage` | `tests/bluetooth-context.test.ts` "finishing a sentence forgets…"; `tests/context-switch.test.ts` "a new message forgets the question…" | **verified here** |
| C11 | none | time of day | **No rule.** No step of the scenario depends on the time, so the app does not use it. Adding one would be a guess, not the scenario | none | none (no rule) | not used, on purpose |
| C12 | none | face | **No rule in this service.** The scenario does not ask the app to recognise a face; nothing is stored about a face. Face and gaze work, if any, belongs to its owner's section of the plan | none | none (no rule) | not used, on purpose |

## Real run (check B-4), to fill in on the day

Procedure: `docs/REAL_HARDWARE.md` sections 2 and 3. A friend's phone runs nRF Connect (Advertiser) with the local name
`SS-CLINIC`; `tools/bluetooth/devices.json` has `{ "label": "clinic-beacon", "match": { "name_prefix": "SS-CLINIC" }, "place": "Clinic" }`
(the file is git-ignored: never commit it). `npm run server`, `python tools/bluetooth/scan.py -v` (**no** `--fake`), the app at
`http://localhost:5173/?server=ws://localhost:8787`.

| State | What to see | Screenshot (team drive, not git) | Seen? |
| --- | --- | --- | --- |
| Phone advertising, near | scanner does not print FAKE; chip `Bluetooth: someone · Clinic` without "(demo device)"; Clinic chosen on 04; Clinic words on 09 and cards on 10 | | not run yet |
| Phone stops advertising | chip disappears after about two scans; 04 is the manual choice again | | not run yet |
| Second advertiser `SS-SHOP` while spelling on 06 | the question "Switch from Clinic?"; "Stay" keeps Clinic; "Switch" changes the card pack | | not run yet |

Write down: computer and adapter, phone model (no address), seconds to first detection, seconds to lose it, `min_rssi`.
A phone may change its Bluetooth address; matching by the advertised **name** avoids that (`REAL_HARDWARE.md` section 0).
