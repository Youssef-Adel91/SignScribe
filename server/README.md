# Sentence server

Turns the words a person chose into one natural sentence. The app already writes a sentence with simple offline rules; the server can ask a language model for a nicer one. **The app shows the offline sentence at once and swaps in the server's only if it arrives in time AND passes the safety rule.** Without the server nothing is lost.

    cp .env.example .env        # put ANTHROPIC_API_KEY in it (optional: without it the server answers with the offline rules)
    npm run server              # WebSocket :8787 and plain TCP :8788, on 127.0.0.1
    npm run dev                 # then open  http://localhost:5173/?server=ws://localhost:8787

**Start-up check:** with a key set, the server makes one real request when it starts and prints a loud `!!! WARNING` if the API answers 404 (model not found), 400, 401/403 (key refused), 429 or cannot be reached; `/health` then says `languageModel: failed: <kind>`. Without this check a wrong model name would only show up as sentences that are always the offline ones. The default model id is `claude-haiku-4-5-20251001`; set `SENTENCE_MODEL` to another id your key can use.

**Do not expose it.** The server listens on `127.0.0.1`. **Never set `HOST=0.0.0.0` (or a public address) while `ANTHROPIC_API_KEY` is set**: anyone who can connect spends your API quota, and the plain TCP door has no origin check at all. Same for `ALLOWED_ORIGINS=*`, which is for tests only. The server prints a `!!! WARNING` at start for both. If it must be reachable from other computers, put it behind a proxy that authenticates callers and keep these limits low.

**Limits** (all in `.env.example`): `RATE_LIMIT` messages per connection per 10 s (default 20, bad messages count), **`GLOBAL_RATE_LIMIT` messages from all connections together per 10 s (default 100)**, **`MAX_CONNECTIONS` open WebSocket + TCP connections together (default 30)**; over the cap a WebSocket is closed with code 1013 and a TCP client gets a `rate_limited` "server busy" line. Each message is also limited to 4096 bytes, and the language model call to 4 s.

The key stays in the server process (`.env` is git-ignored); the browser never sees it. For a deployed build set `VITE_SENTENCE_URL=wss://…` at build time. The page address `?server=` is accepted **only for localhost**, so a link cannot send someone's words to a stranger's server. The comparison study (`?study=1`) never uses the server.

## Two doors, one service

- **WebSocket** (the app; browsers cannot open raw sockets). Only origins in `ALLOWED_ORIGINS` may connect.
- **Plain TCP socket**, one JSON message per line, for clients written like the lab's Python socket client: `python server/examples/client.py doctor help`.

## Messages (JSON; text frame over WebSocket, one line over TCP)

Request:

    {"id":"1","type":"suggest","words":["DOCTOR","HELP"],"place":"Clinic","attempt":0,"avoid":["Doctor help."]}
    {"id":"2","type":"ping"}

`words`: 1 to 12 words, letters only. `place`: Clinic, Shop, Work or Home. `attempt`: 0 first, +1 for each "try another". `avoid`: up to 3 sentences already shown. Answers carry the same `id`:

    {"id":"1","ok":true,"type":"suggest","sentence":"I need a doctor, please help.","source":"llm"}
    {"id":"1","ok":true,"type":"suggest","sentence":"Doctor help.","source":"offline","note":"language model answer rejected (added word)"}
    {"id":"2","ok":true,"type":"pong"}
    {"id":"x","ok":false,"error":"bad_request","message":"'place' must be one of Clinic, Shop, Work, Home"}

Presence (from the Bluetooth scanner `tools/bluetooth/scan.py`, over the TCP door, one JSON line):

    {"id":"p7","type":"presence","userId":"youssef","place":"Clinic","rssi":-58,"demo":false}
    {"id":"p8","type":"presence","userId":null,"place":null,"rssi":null,"demo":false}     (nobody known nearby)
    {"id":"p7","ok":true,"type":"presence"}

`userId`: null or 1 to 32 letters, digits, `-` or `_` (a label from the scanner's config file, never a name or a device address). `place`: null or Clinic, Shop, Work, Home. `rssi`: whole dBm, -127 to 0 (null when nothing was found). `demo`: true when the device is simulated (`scan.py --fake`): the server logs it as a DEMO device. **A presence message may carry only these fields**: any other field (an `address`, a `name`) makes the whole message `bad_request`, so a device address cannot reach the server's memory or logs. The server keeps the last presence in memory only and forgets it after `PRESENCE_TTL_MS` (15 s) without a heartbeat. It logs a presence only when it changes and shows the labels only, never the signal strength. Presence messages have their own limit, `PRESENCE_RATE_LIMIT` (10 per 10 s for everyone together) on top of the per-connection and global ones.

Pushed to every connected app over the WebSocket (no `id`, nobody asked for it; sent to a new connection at once if someone is detected, and on every change, including when a presence expires without a refresh):

    {"type":"context","userId":"youssef","place":"Clinic","demo":false}
    {"type":"context","userId":null,"place":null,"demo":false}                     (nobody detected any more)

The app checks every pushed message strictly (`parseContextPush`) and ignores anything that does not fit. The comparison study (`?study=1`) and the collection mode never listen to it.

Letter (from the dollarpy client `tools/dollarpy/classify_live.py`, TCP, one JSON line):

    {"id":"l1","type":"letter","letter":"J","score":0.83,"source":"dollarpy","demo":false}
    {"id":"l1","ok":true,"type":"letter"}

`action` (Phase IV): `{"id":"a1","type":"action","kind":"skeleton","name":"wave","score":0.9,"source":"dollarpy","demo":false}`; `kind` is `skeleton` or `object`, `name` a short lowercase name, closed fields. The server pushes the same fields (without `id`) to every connected app, keeps nothing (an action that reached no app is dropped on purpose: a late "wave" would open help out of the blue) and has its own limit, `ACTION_RATE_LIMIT` (10 per 10 s for everyone).

`gaze` (Phase IV): `{"id":"g1","type":"gaze","x":0.4,"y":0.6,"source":"run_gaze","demo":false}` from `tools/gaze/run_gaze.py`; `x`, `y` are parts of the screen (-1..2, a little outside = looking away), closed fields. Pushed with the same fields (without `id`) to every connected app, never stored, only counts logged (every 100). The app uses it only with `?gaze=1` and only when it has no calibration of its own. Own limit `GAZE_RATE_LIMIT` (300 per 10 s; about 15 a second is the normal pace).

`letter`: exactly one letter of any script. `score`: 0 to 1. `source`: a short lowercase label. `demo`: true for simulated input. Only these fields are allowed. The server pushes `{"type":"letter","letter":"J","score":0.83,"source":"dollarpy","demo":false}` to every connected app, stores nothing, does not log the letter (it is the person's text) and has its own limit, `LETTER_RATE_LIMIT` (10 per 10 s for everyone). A letter an app has already received is never replayed. A letter that reached **no** app (none connected yet, or the app was still connecting) is held in memory for `LETTER_HOLD_MS` (5 s, 0 = off) and handed once to the next app that connects, so a second of delay cannot lose it; the app only offers it, the person still adds it by pointing. The server log says, without the letter, `letter #N received; sent to K WebSocket clients`. `/health` shows `webSocketClients` and `lettersRelayed` (counts only). The app only shows it; the person adds it by pointing and holding.

**Finished words, for the Unity AR app** (`unity/README.md`, `docs/AR.md`). The app sends each word the person finishes, once; an AR client subscribes once and then gets one line per word:

    {"id":"w1","type":"word","word":"DOCTOR","place":"Clinic","alphabet":"asl","source":"spell"}
    {"id":"w1","ok":true,"type":"word","subscribers":1}
    {"id":"u1","type":"subscribe","topic":"word"}
    {"id":"u1","ok":true,"type":"subscribe","topic":"word"}
    {"type":"word","word":"DOCTOR","place":"Clinic","alphabet":"asl","source":"spell","info":{"title":"Physician","explanation":"A physician … is a health professional who practices medicine.","imageUrl":"https://upload.wikimedia.org/…","pageUrl":"https://en.wikipedia.org/wiki/Physician","provider":"wikipedia"},"note":null}

`word`: letters only, at most 30 (Arabic letters with `alphabet` `arsl`). `source`: `spell` or `card`. Only these fields are allowed. `subscribe`: `topic` `word` (the frame bridge adds its own topic). Before pushing, the server looks the word up once (`server/wordInfo.ts`): the Wikipedia page summary (Arabic Wikipedia for `arsl`), else the first definition from dictionaryapi.dev (English only, no picture). The explanation is cut to one or two sentences and 280 characters; a picture is passed on only if it is `https` on `upload.wikimedia.org`; 4 s timeout (`WORD_INFO_TIMEOUT_MS`); results are cached in memory. **Nothing is looked up while no client is subscribed**, only the word is sent to those sites, and the word is never logged (`word #N sent to K subscribers`). `WORD_INFO=off` never goes online: `info` is null and `note` says why. Limit: `WORD_RATE_LIMIT` (20 per 10 s for everyone). `/health` shows `wordSubscribers`.

Trust: whoever can reach the TCP door can claim any presence. Keep the server on `127.0.0.1` (the default); a presence only chooses the place and loads settings the person already saved, and the app shows it and lets the person override it.

Errors: `bad_request`, `too_large` (over 4096 bytes), `rate_limited` (default 20 messages per 10 s per connection, bad messages count too), `server_error`.

### Users' words (content by context, docs/CONTENT.md)
    {"id":"c1","type":"content_put","userId":"sara","place":"Clinic","item":{"id":"u1","word":"Nurse","icon":"heart"}}
    {"id":"c2","type":"content_put","userId":"sara","place":"Clinic","hide":{"word":"Doctor","hidden":true}}
    {"id":"c3","type":"content_delete","userId":"sara","place":"Clinic","itemId":"u1"}
    {"id":"c4","type":"content_list","userId":"sara"}
    {"id":"c4","ok":true,"type":"content","userId":"sara","content":{"Clinic":{"added":[],"hidden":["doctor"],"order":[]},...}}
Every answer carries the user's whole content after the change. Stored as one JSON file per user in `CONTENT_DIR` (default `server/data/content`, git-ignored; empty = off). Same rate limits as the other messages; unknown fields are refused.

## The safety rule (`src/nlp/validate.ts`, checked on the server AND again in the browser and in the state machine)

1. every chosen word is in the sentence (endings like -s, -ed, -ing are fine);
2. nothing else is added except a small list of helper words (articles, pronouns, "please", "need", "want", …). No new nouns, names, numbers, times, places or negations;
3. at most 25 words, two sentences, plain letters and punctuation, no links.

If the model's sentence breaks it, is slow (4 s), fails, or repeats a sentence the person has seen, the server answers with the offline sentence and says why in `note`. The app also never uses an answer whose source is not the language model. The server logs only the kind of problem (for example "added word"), never the person's words.

## Verified, and not

Verified here: protocol parsing, the rule on many cases (including the offline builder for every card pack), the service's fallbacks with a fake model, the Anthropic request format with a fake HTTP client, real WebSocket and real TCP sockets, origin refusal, rate limiting, the app with a real server, a server that is down and a hostile one (`npm run e2e:server`).
**Not verified: the real language model.** No call to the Anthropic API was made (no key in the build environment): the start-up check is tested with a fake HTTP client only, and the model name in `.env.example` and the prompt are untested against the live API, and the quality of its sentences is unknown. Try it with a key, then read `note` on the answers for how often the rule rejects it.

## Private face results (Phase IV, Person D)

A browser opting in adds an optional `face` object to its [camera stream](../docs/FRAME_BRIDGE.md). It contains `identify` and `expressions` booleans and an action of `watch`, `enroll` or `forget`. A local TCP reader with `consumer:"face"` receives only frames with this object. Other subscribers never get the options. The worker replies with presence, emotion or a fixed faceStatus code over a separate TCP connection. Results return on the same publishing WebSocket. The worker uses the same token as its TCP request id. Two example payloads are shown below. At runtime the token changes whenever the user changes the monitoring options.

    {"id":"0123456789abcdef0123456789abcdef","type":"presence","source":"face","userId":"P01","demo":false}
    {"id":"0123456789abcdef0123456789abcdef","type":"emotion","label":"neutral","confidence":0.78,"t":1700000000000}

A null userId clears the face suggestion. Emotion labels come from `EXPRESSIONS` in `src/nlp/protocol.ts`, confidence is in [0,1] and t is Unix time in milliseconds. Only the matching tab receives a copy without the id. No photo, face template, gender, place or RSSI is allowed in these messages. They have no history or replay. Bluetooth remains separate, with an optional explicit source of `bluetooth`.
