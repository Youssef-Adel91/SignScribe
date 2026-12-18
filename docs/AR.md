# AR object

Rubric row: **Display AR Object (2 pts)**. Owner: Person B. Route: **Unity** (`unity/`), see `docs/PHASE4.md`.

## What the person sees

The person spells a word with signs in the web app and confirms it (space or thumbs up, or answers the word suggestion),
or adds a picture card. At that moment the **finished word appears in 3D** in the Unity AR app, on the live camera
picture, together with **a picture of what the word means and a short explanation of it**:

- With Vuforia (the lab's route) the word stands on a printed marker on the desk and follows the marker when it moves.
- Without Vuforia, the word floats in front of the webcam picture.

Why it is there: the reader (Mr. Hassan in the scenario) sees each word as it is finished, with a picture that makes a
mistaken word obvious at once (a picture of a doctor for DOCTOR), before the whole sentence is shown on screen 12. For the
signer it is feedback that the word was understood. The picture and explanation come from Wikipedia, so they are general
knowledge about the word, not a medical statement.

## How it works

    web app: a word is finished (src/nlp/WordBridge.tsx, src/nlp/wordSender.ts)
      -> WebSocket {"type":"word", word, place, alphabet, source}          once per word, none lost while connecting
    server (npm run server): server/words.ts, server/wordInfo.ts
      -> Wikipedia page summary (Arabic Wikipedia for ArSL): 1-2 sentences + thumbnail
         else dictionaryapi.dev: definition, no picture; else a plain note
         only while an AR app is subscribed; WORD_INFO=off = never online
      -> TCP, one JSON line per word, to every subscriber of "word"
    Unity (unity/SignScribeAR): SignScribeClient.cs (reader thread) -> WordStage.cs
      -> 3D word (layered TextMesh), explanation panel with its source (can be switched off), picture downloaded from
         upload.wikimedia.org; without one, the app's own card icon for the 16 card words (Resources/CardIcons)

Setup, scenes and settings: `unity/README.md`. Messages: `server/README.md`.

## The in-app word tag (kept, optional)

The web app also has its own small AR tag: a 3D label with the letters being spelt, floating over the signing hand on
screens 06, 07, 09 and 10 (three.js 0.187.0, `src/ar/`). It is **off by default** (screen 14, "Word tag on the camera"). It
shows the word *while* it is being spelt; Unity shows it *once finished*, with the picture. The rubric demo is the Unity
app; the tag can stay off. Its maths is tested in `tests/ar-anchor.test.ts` (23 cases); `npm run e2e` runs the flow with
it on and `npm run e2e:ar-off` with it off.

## What is verified, and what is not

| Check | How | Status |
| --- | --- | --- |
| Word and subscribe messages; parsing of Wikipedia and dictionary answers; only Wikimedia https pictures; 4 s timeout; cache; nothing looked up without a subscriber; the word never logged | `tests/word-relay.test.ts` (with a fake Wikipedia; the real sites were not reachable from the build machine) | **verified here** |
| Each finished word sent once, none lost while the socket opens, nothing for a delete | `tests/word-sender.test.ts`; `npm run e2e:words` (built app in Chromium -> real server -> TCP subscriber that uses the Unity client's subscribe line) | **verified here** |
| C# helpers: wrapping, Arabic reading order, line splitting, retry pause | `npm run unity:check` (Mono) | **verified here** |
| The Unity scripts compile | `npm run unity:check`, against a stand-in of the Unity API (`unity/tests/UnityStubs.cs`) | **partly**: catches C# mistakes only. **Not opened in Unity yet** |
| The 3D word on a Vuforia marker with a real Wikipedia picture | Unity on the demo laptop, second camera, internet | **needs my machine**, not run yet. Keep a 30-60 s recording |
| Speed (word finished -> shown in Unity) | stopwatch or screen recording on the demo laptop | **needs my machine**. No number is claimed |
| Arabic words with joined letters | Unity's built-in text cannot join Arabic letters | **not met** (shown with separate letters in reading order) |
