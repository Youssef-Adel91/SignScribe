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
| Sign up | The camera opens. An unknown face gets "Save my face ID?" > "I agree" > three samples > "That's me". The account is made and the person may type a name (optional). A face that is already saved goes straight to "That's me". |
| Log in | The camera opens, the face tool suggests the ID, "That's me" opens the account: name, settings, place and words come back, with the screen where the person stopped. |
| Continue without an account | The app as before; nothing is saved online. |

Every step is by hand; thumbs down goes back. The app says where the person stopped but does not jump to that screen,
because the message of that session is gone.

## What is saved online

`profiles` (name), `user_settings`, `user_words`, `user_progress` (place and screen). Row level security lets an
account read and change only its own rows. Changes are written about 0.8 s after they happen. If the saved data cannot
be read, nothing is written, so it is not overwritten.

## Limits to say out loud

- **Face vectors and face IDs never leave the computer.** Which account a face ID opens is kept in this browser's
  `localStorage` (`signscribe.account.facelinks.v2`) with the login tokens.
- So an account opens only in the browser where it was made. Clearing the browser data loses the way in; there is no
  e-mail to recover it. The person can sign up again, the old rows stay in the database.
- A face match can be wrong, and a photograph can fool it (docs/FACE.md). This is a convenience for a demo, not
  security. That is why "That's me" is always asked.
- "Forget all faces" deletes the faces, not the online rows. Delete those in Supabase > Authentication > Users.
