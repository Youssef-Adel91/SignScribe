# Accounts: Sign up and Log in (Supabase)

The welcome screen (01) starts with two big cards, **Sign up** and **Log in**, plus "Continue without an account".
It builds on the face ID work (docs/FACE.md). The whole feature is **off** unless `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY` are set, and it is always off in `?study=1` and `?collect=1`, so the study and the
checks start exactly as before.

## Set up (once)

1. In your Supabase project open the SQL editor and run `supabase/schema.sql` (4 tables, row level security: a person
   can read and change only their own rows).
2. Put the project URL and the **publishable** key in `.env` (see `.env.example`). Never the secret/service-role key.
3. Authentication > Providers: e-mail is on by default. If "Confirm e-mail" is on, a new person must confirm the mail
   before the first log in (the app says so). For a classroom demo you may switch it off.
4. `npm run build` and `npm run preview` (or `npm run dev`).

## What the person sees

| Card | What happens |
| --- | --- |
| Sign up | Name, e-mail, password (typed once). Then "Set up Face ID": the same enroll steps as Face ID, then "That's me" links the face to the account **on this computer**. |
| Log in | The camera opens and the face tool identifies. "That's me" logs in. E-mail and password is the fallback on the same screen. |
| Continue without an account | The app works as before (gesture only, nothing saved online). |

## What is saved in the account

| Table | Content |
| --- | --- |
| `profiles` | display name |
| `user_settings` | the settings (hand, language, text size, contrast, dwell, voice, feedback, colours, AR, eye options) |
| `user_words` | "My words" for every place (the same JSON as the local store, changed by the same rules) |
| `user_progress` | the place and the screen number the person was on last |

Settings and progress are written about 0.8 s after a change. If the service cannot be reached the app keeps working
with what is on the computer and nothing is lost on the screen.

## Rules this keeps

- **Face vectors never leave the computer.** Supabase gets no face data and no face ID. The link "face ID -> account"
  is a small entry in this browser's `localStorage` (`signscribe.account.facelinks.v1`) with the e-mail and the
  session tokens, renewed whenever the service renews them. Test: `tests/account-store.test.ts`.
- A face match is a convenience, not security: a wrong or look-alike match would log in as the linked account on that
  computer. Anyone using the browser profile can read the stored tokens. Use it for the demo and the study, not for
  anything sensitive. "Sign out" does not remove the link; "Forget all faces" (Face tools) removes the faces.
- Passwords are handled only by Supabase Auth; the app never stores them.

## Not done / needs people

- **Last screen**: the account stores the screen number, and the place is restored on log in. The app does not jump
  back to that screen (a message is half built, a jump would skip the checks); it tells the person where they stopped.
- Not run against a live Supabase project from here (the project in the request was not reachable from this session):
  **needs my project** for the first real sign up, log in, face link and sync.
- Face login on a real camera: **needs my camera**.
