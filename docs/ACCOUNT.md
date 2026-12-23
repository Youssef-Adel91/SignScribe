# Accounts: Sign up and Log in with the face (Supabase)

The welcome screen (01) starts with two big cards, **Sign up** and **Log in**, plus "Continue without an account".
The face is the only key: there is no e-mail and no password. It uses the Face ID work as it is (docs/FACE.md).
The feature is off unless `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set, and always off with
`?study=1` and `?collect=1`.

## Set up (once)

1. Supabase > SQL editor: run `supabase/schema.sql` (safe to run again).
2. Supabase > Authentication > Sign In / Providers: turn on **Allow anonymous sign-ins**. That is Supabase's name for
   an account without e-mail or password; every person still gets their own user and their own rows.
3. Put the project URL and the **publishable** key in `.env` (see `.env.example`). Never the secret key.
4. Prepare the face tool once: "First run on Windows" in docs/FACE.md.

## Run it

Three terminals in the project folder:

```powershell
$env:HOST="127.0.0.1"; npm run server
..\.venv-face\Scripts\python.exe tools/face/service.py
npm run build; npm run preview
```

The face tool connects to `127.0.0.1`. If `.env` has a network address in `HOST` (used for the AR headset laptop), the
server listens only there and the face tool cannot reach it; the `$env:HOST` above overrides it for that terminal.

Open http://localhost:4173 on the same computer. Always use the same address: `localhost:5173` and `localhost:4173`
are different sites for the browser, so a face signed up on one is not known on the other.

## The steps

| Card | What happens |
| --- | --- |
| Sign up | The camera opens. An unknown face gets "Save my face ID?" > "I agree" > three samples > "That's me". The person types a name, "Save and log in" goes to Log in. |
| Log in | The face is recognised by itself: "Welcome, <name>" with the person's own settings, place and words, and the screen where they stopped. "Not me" goes back. |
| Continue without an account | The app as before; nothing is saved online and no face is watched. |

Every step is by hand; thumbs down goes back.

## The account follows the face

While someone is logged in the camera keeps looking (the "Stop sharing" chip shows it, their name is next to it):

- Another known face for about 3 s: the account is saved and closed, Log in opens the account of the new person.
- An unknown face for about 6 s: the same, and Log in offers Sign up. Longer, because a hand before the face or a turned head
  can also look unknown.
- The times add up: a reading that jumps between "known", "unknown" and "no face" does not start again. Only seeing the
  owner again does. With two faces in view nothing happens, so the first person has to leave the picture.
- When something is not running the chip says which: "start the face tool", "start the server", "face tool error".
- The chip with the name says what the camera sees: "another person", "face not recognised", "more than one face".
  If it shows only the name while someone else sits there, the face tool takes them for the owner: start it stricter,
  `tools/face/service.py --threshold 0.30`, or calibrate it (docs/FACE.md).
- **Never while a message is being written or shown**: the reader looks at the screen too. It happens after the message.
- "Stop sharing" ends the watching until the next log in. No face in view changes nothing.

## Expressions and calm mode work by themselves

Nobody chooses "Face ID", "Expressions" or "Calm offers" any more; the card on the welcome screen is gone too. From the
log in until the person leaves, the face tool also guesses the expression, on every screen. The chip with the name shows
it ("camera guess: happy"), except on the review and share screens, which another person reads.

The calm card appears by itself while spelling, by the rule in docs/FACE.md: about 6 s of sad, angry or fear guesses
together with a rejected letter or a lost hand. It still **asks** ("Try it" / "Dismiss"): the guess can be wrong and the
screen should not change under someone's hand. "Forget all faces" and "Stop sharing" are in the settings (14) under
"Camera tools". Without an account no expression is read. Without the `VITE_SUPABASE_*` values the old switches stay on
screen 14, as there is no log in to start them.

A new account starts from the default settings. Settings changed in an account are not kept as the settings of this
computer. The times are design choices, not measured.

## What is saved online

`profiles` (name), `user_settings`, `user_words`, `user_progress` (place and screen). Row level security lets an
account read and change only its own rows. Changes are written about 0.8 s after they happen. If the saved data cannot
be read, nothing is written, so it is not overwritten.

## Limits to say out loud

- **Face vectors and face IDs never leave the computer.** Which account a face ID opens is kept in this browser's
  `localStorage` (`signscribe.account.facelinks.v2`) with the login tokens.
- So an account opens only in the browser where it was made. It is not a way to keep data private from other people at the same computer. Clearing the browser data loses the way in; there is no
  e-mail to recover it. The person can sign up again, the old rows stay in the database.
- A face match can be wrong, and a photograph can fool it (docs/FACE.md). This is a convenience for a demo, not
  security. Log in does not ask "Is this you?" any more (Youssef's choice), so the screen shows the name and "Not me".
- "Forget all faces" deletes the faces, not the online rows. Delete those in Supabase > Authentication > Users.
