# AR word tag

Rubric row: **Display AR Object (2 pts)**. Owner: Person B (branch `phase4/b-ar-context`). Route decision: `docs/PHASE4.md`,
section "Course Phase 4: AR route".

## What it is and why it is there

A small 3D tag floats on the live camera picture, attached to something real, and follows it when it moves:

| Screen | Attached to | The tag says |
| --- | --- | --- |
| 06 / 07 Spell | the signing hand (never the command-zone hand), above the fingers | the letters so far and the letter being held (`HEL` + `O`), or "Sign a letter" before the first one |
| 09 Word suggestion | the signing hand | the suggested word (`HELLO`) |
| 10 Picture card | the held card, centred above its box, when the card detector sees one; otherwise the hand | the card's word (`DOCTOR`), or "Show a card" |

It is **not decoration**: the person signs while watching their own hand, so the word being built is shown where their eyes
already are, instead of only in the message panel to the side. It also shows that the app is following the right hand (the tag
sits on the signing hand, not on the command-zone hand). On every other screen there is no tag.

It is a real 3D object: a box with a thickness and lit sides, a cone under it that points at the hand, rendered with three.js on
a transparent WebGL canvas over the camera. It tilts with the hand (up to 25 degrees, so the word stays readable) and turns a
little about its vertical axis as it tilts, so its thickness shows.

## On / off

Screen 14 "Make it comfortable", card **Word tag on the camera (AR)**: "Tag off" / "Tag on", chosen by point and hold like every
other setting. **Off by default**: some people find a moving object near their hand distracting (PACT: users must not feel
rushed or watched). The choice is saved with the other settings, and per person when Bluetooth recognises them
(`src/state/profiles.ts`). With the tag off, three.js is not even downloaded.

If the browser has no WebGL, the camera shows "AR tag is not available in this browser" and everything else works.

## How the position is worked out (`src/ar/anchor.ts`, pure, tested)

1. **Mapping.** Landmarks are MediaPipe's, 0..1 of the un-mirrored frame. The panel shows the picture mirrored and cropped like
   `object-fit: cover`. `toPanel` uses the same mapping as the skeleton drawing, so the tag lands on the hand the person sees.
2. **Which hand.** `pickHand`: never a hand the gesture controller says is in the command zone (matched by wrist position), then
   the biggest one; it does not flip between two hands of almost the same size (it needs 25 % more to switch).
3. **Anchor.** `poseOf`: the centre of the palm (landmarks 0, 5, 9, 13, 17), lifted 2.1 palm lengths along the hand's own "up"
   (wrist to middle knuckle), so it stays above the fingertips when the hand tilts. A fingertip anchor (landmark 8) also exists.
4. **Scale.** Palm length divided by 12 % of the panel height (a hand at about one metre gives 1), clamped to 0.5 .. 1.8.
5. **Smoothing.** `PoseSmoother`: exponential, with a 60 ms time constant measured in milliseconds, not frames, so it behaves the
   same at 15 or 60 fps. After a jump the tag is 95 % of the way there within 180 ms. A gap over 300 ms (the hand was lost) snaps
   to the new place instead of sliding across the screen.
6. **Edges.** `keepInside` keeps the whole tag on the panel when the hand is near the top edge.

The card anchor (`poseAboveBox`) uses the card detector's box. **No card detector is trained yet** (`docs/CARDS.md`), so on a
real camera screen 10 shows the tag over the hand until a model exists.

## Files

| File | What |
| --- | --- |
| `src/ar/anchor.ts` | the maths above, no DOM |
| `src/ar/ArLayer.tsx`, `ArLayer.module.css` | the three.js scene, mounted inside the camera view of screens 06, 07, 09, 10 |
| `src/screens/S14Comfort.tsx` | the on / off choice |
| `src/state/machine.ts`, `settings.ts` | `ar` setting, `CHOOSE_AR` event |
| `src/vision/controller.ts` | each hand view now carries its wrist, so the tag can avoid the command-zone hand |
| `tests/ar-anchor.test.ts` | 23 cases: follows left / right / up / down, near / far scale, tilt, tip anchor, zone hand, lag bound, frame-rate independence, jitter, snap after loss, edges, tag text per screen |
| `tests/bench/pipeline.bench.ts` | "AR anchor: pick hand + pose + smoothing" |
| `tools/e2e/flow.mjs` | `npm run e2e` turns the tag on in 14 and checks it is drawn on 06; `npm run e2e:ar-off` runs the same flow with it off |

three.js is **0.187.0, pinned exactly** in `package.json`, bundled from npm by Vite into its own file that is loaded only when
the tag is on. Nothing is fetched from a CDN at run time.

## What is verified, and what is not

| Check | How | Status |
| --- | --- | --- |
| B-1 anchor maths | `npx vitest run tests/ar*.test.ts` | **verified here** (synthetic hands: proves the maths, not the look) |
| B-3 gestures still work with AR on and off | `npm run e2e` (tag on) and `npm run e2e:ar-off` | **verified here**, synthetic hands in headless Chromium; both runs all green |
| The tag is drawn and follows the hand | screenshots of the mock-vision flow in the build environment | **verified here** on synthetic hands only |
| B-2 on a real camera: move the hand left, right, near, far for 20 s; keep a recording; say if it jitters | real webcam | **needs my camera**, not run yet |
| Speed | `npm run bench` (anchor maths only), and `/?perf=1` recorded with the tag on and off on the same machine (`docs/PERF.md`) | **needs my camera**. No fps or latency figure is claimed. The bench result from the build machine is not a user's machine and is not quoted |
| Occlusion | the tag is always drawn in front of the hand; it does not hide behind fingers | **not met** (not attempted: MediaPipe gives no depth map) |

## How to try it

1. `npm run dev`, open `http://localhost:5173`, go to screen 14 and point and hold **Tag on**.
2. Continue to 06 and hold your signing hand in the signing area: the tag says "Sign a letter" above your fingers.
3. Move the hand left, right, nearer and farther; tilt it. Hold a letter: the tag shows it.
4. Without a camera: `?dev=1&vision=mock` and the developer simulator.
