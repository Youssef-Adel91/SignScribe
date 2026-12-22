# Comparison study: pointing by hand vs pointing with the eyes

> **Phase IV sessions (2026-12-22): open `/?study=1&second=eyes`.** Both techniques are gestures: choose by **pointing with the hand** or by
> **looking** (the eye pointer, docs/GAZE.md). The same app, screens and tasks; only the way of choosing differs, and thumbs up / down confirm in both.
> The first design (`/?study=1`, camera against keyboard and mouse, decided in PLAN.md) stays available. Person E proposed the change because
> the project must be used without keyboard and mouse; **the team and the TA have to confirm it.** The two kinds of session are never analysed together (the script refuses).
> The participant uses the mouse only for the questionnaires, which are not part of the comparison.

Course requirement: compare two different interaction techniques and evaluate them on user satisfaction, engagement, usability and surveys.

> **Never commit participant data to this repository (it is public).** That means the study exports (trials, survey, scores, profile, session, comparison, JSON), the recorded takes of hand landmarks, the card photographs and anything in `exports/`, `docs/reports/` or `takes/`. They are in `.gitignore` as a safety net, not as permission: keep them on an access-controlled drive, check `git status` before every commit, and if something was committed by mistake tell the team at once (deleting it in a later commit does not remove it from the history).

## Problem and target users (defined first, as Lab 3 asks)
- **Problem:** writing a short message when speech or a keyboard is not an option. SignScribe lets a person build the message with hand signs and picture cards in front of a camera.
- **Target users of the product:** people who communicate with signs (deaf or hard of hearing) and who need to write messages in everyday places (clinic, shop, work, home).
- **Participants of this study (Phase IV):** four members of the project team (P01 to P04) and one person from outside (P05). They are NOT the target users, so results say something about the interaction techniques, not about signers. **Bias, to be written in the report:** the team members built the app, already know its gestures and want it to do well, so times are likely shorter and ratings higher than those of new users. P05 is shown separately in the tables; one person cannot stand for new users.

## Participant information sheet
Give this to every participant (or read it out) before the session. Fill in the two places marked `<…>`.

> **SignScribe: writing a message by pointing with your hand or with your eyes**
>
> **What this is.** A university course project (<course, university>) comparing two ways of writing a short message in front of a camera: choosing words by pointing with your hand, and choosing words by looking at them. We are testing the *program*, not you. There are no right or wrong answers. You must be 18 or older.
>
> **What you will do (about <20-30> minutes).** Answer a few questions about yourself, write three short messages with one method and answer a questionnaire, then do the same with the other method and answer a last questionnaire.
>
> **What is recorded.** Your *participant number* (not your name); your answers to the background questions (age group, writing hand, how much sign language you know, experience with gesture interfaces, comfort with keyboard and mouse); one number that says how exactly the program can tell where you look (an error in pixels); for every message the time it took, the mistakes and corrections, how many sentences you were shown, the final sentence, and whether you gave up; your questionnaire answers; and, once per session, technical details of the computer (browser, screen size, number of processor cores, the app version) plus how fast the camera and hand tracking ran.
>
> **What is NOT recorded.** Your name, your face, any picture or video, or sound. The camera picture is processed inside the browser on this computer and is not saved or sent anywhere. Only numbers that describe your hand, and the position of your eyes and head, are used while you are using the program. They are not stored in the study.
>
> **Your eyes and face.** For the eye method the program finds your eyes in the camera picture and estimates where on the screen you look. You first look at 16 dots so that it can adjust to you. This happens only inside the browser: where you looked is **not** saved. Other versions of this program can recognise a face or estimate a facial expression; **both are switched off in this study**.
>
> **Words and the internet.** In this study the program works offline: your words are *not* sent to any server. (Outside the study, if the sentence server is switched on with an API key, the words you choose and the place are sent to the Anthropic API to write a nicer sentence; this is off for study sessions. Some browsers also read text aloud with an online voice, which can send the text to the browser's maker: before the first task the facilitator sets the app's voice to Silent.)
>
> **Where the data goes.** It is saved in the browser of the facilitator's computer until it is exported to a file, which is kept on <access-controlled storage> and used only for this course project and its report. The report, which is public, shows averages and, under the participant number only, each person's times, error counts and questionnaire scores. Single answers are not published. Data are kept until <date> and then deleted.
>
> **You can stop at any time**, without giving a reason and without any consequence: say "stop" to the facilitator, or just stop, or close the window. The facilitator ends your session ("Participant gave up") and nothing you did is kept against you. **To have your data deleted**, give the facilitator your participant number during the session or contact <name and email> afterwards, before <date>.
>
> **Questions?** <name and email of a team member and of the course instructor>.

Notes for the team:
- Why the sentence about eyes and face is true: gaze points stay in memory and the study exports only the median error of the accuracy test (`gaze_error_px`); the adaptive layout, the only gaze feature that writes to the browser's storage, is switched off by the study. Face ID and emotion need the Python service and the server connection, and `?study=1` never connects to a server and never starts the camera sharing (`src/app/App.tsx`). Do not run `tools/face/service.py` during a session and do not press the CSV buttons of the gaze panel.
- Check with the course instructor or TA whether the course needs an ethics review for a study with people, and keep the signed or ticked consent record with the participant number.
- The sheet is written for the study as it is built. If you turn on the sentence server, record cameras, store takes, or change what is exported, change the sheet first.
- Collection mode (`/?collect=1`) is a separate activity: it stores hand-landmark numbers. Tell those participants what is recorded (numbers describing the hand, no pictures; signer code instead of a name), and apply the same rules about 18+ and stopping.

## Design
- **Technique 1:** pointing with the hand and holding. **Technique 2:** looking (the eye pointer; when it cannot tell close words apart it shows two or three of them big and asks again). In each block only its own technique can choose (`src/study/technique.ts`), and the eye pointer's correction learned from the hand is off, so the hand block cannot change the eye block. After two pilot runs by one team member (participant number 98, 2026-12-22, not part of the results) the pages were changed for this study only, the same for both techniques: the four places and the words fill the page (the eyes can be followed only to within a few hundred pixels), thumbs up / down count anywhere in the picture, a fist does nothing (a resting hand had deleted words) and "Delete last word" is a tile, the eyes need about 1.2 s of looking near a tile, the accuracy test is required, the app is set to English at every task, and the face model runs only in the eye block because it slows the hand model down. In the first design technique 2 is `KeyboardTask`.
- **Within-subject:** every participant uses both. **Order counterbalanced** with a Latin square over 4 participants (`planFor`, `src/study/design.ts`): the first mode and the task set both alternate, so each mode is first for half of the people and each task set is used with each mode equally often. Use a multiple of 4 participants.
- **With 5 participants (Phase IV):** numbers 1 to 5 are used, one each: P01 eyes(A) then hand(B); P02 hand(B) then eyes(A); P03 eyes(B) then hand(A); P04 hand(A) then eyes(B); P05 = the same as P01. Numbers 1 to 4 are one complete Latin square; the fifth person repeats the first row, because the rubric asks for five. **The imbalance:** the eyes are first for 3 people and the hand for 2; the hand is used with set B by 3 people and with set A by 2. The mixed ANOVA (technique x order) tests the order effect, with very low power.
- **Task:** write a two-word message for a given place (for example "at the Clinic: doctor, help"). Three tasks per method; set A in one method and set B in the other. **The two sets share no word** (A: doctor, help, price, bag, water, medicine; B: food, family, size, pay, meeting, break), so a word typed or shown in the first method is not met again in the second. Letter counts are matched task by task (A: 10, 8, 13; B: 10, 7, 12 letters). Letter counts are only a proxy: typing and signing cost differently, and the sets also differ in place (A: clinic, shop, home; B: home, shop, work). Report this as a limit.
- **Phase IV change (2026-12-17, Person C, decided by the team):** the card detector has 12 classes, so **BAG, WATER and FOOD are no longer picture cards** (`src/data/contexts.json`). They stay task words (the sets above are unchanged), but in the camera method they can only be **spelled** (letter recognition, or the facilitator with `/?woz=1`), not added with a card. Every task still has at least one card word (`tests/study.test.ts`). **Decision (Person E, 2026-12-22, before the first participant):** the facilitator adds *Bag* (Shop), *Water* (Home) and *Food* (Home) once per computer with the content editor (`/?content=1`, the "My words" feature), so all twelve task words can be chosen the same way on screen 10 and tasks A2, A3 and B1 are not harder than the others. All words are then chosen as tiles, in both techniques.
- **Different laptops:** every participant does both techniques on the same laptop, so the comparison inside a person is fair, but cameras, screens and light differ between people and add noise. Say so in the report.
- Both methods use the same sentence builder and the same steps (choose place, add words, look at the sentence, accept or ask for another), so only the input differs.
- **What is measured in these sessions:** choosing word tiles, by hand or by eye. Spelling is not used. No picture-card detector is installed for the study (the experimental one is trained on generated pictures). The report must say so.

## Measures (all logged per trial, `TrialLog`)
Time (ms), corrections (delete / backspace), rejections ("try another"), backs (thumbs down), hand lost (camera), attempts, success (both target words in the final sentence), ended by (done / gave up), final text. Errors = corrections + rejections + backs.

**Time rule, fixed before the first participant (2026-12-22):** the limit is 3 minutes per task. A task given up counts as 180 s (or its real time when longer) and as not done, because otherwise giving up early would look fast. The share of tasks done correctly is analysed as its own measure.

## Surveys (`src/study/survey.ts`)
After each method, one form with **24 closed statements, the same wording for both methods** (no statement names a method; a test checks it), 5 balanced choices of equal range with a neutral middle ("Neither agree nor disagree"):
- **13 own statements**: satisfaction (3), engagement (3), usability (7, one per Lab 2 heuristic: navigation, familiarity, consistency, error prevention, feedback, visual clarity, flexibility and efficiency). **Two are reverse-worded** ("I felt frustrated while I wrote the messages with this method"; "My attention drifted away from the task while I used this method") and are flipped (6 minus the answer) before averaging. They catch people who tick the same column for everything.
- **System Usability Scale, 10 statements** (Brooke, 1996), published wording unchanged, scored 0 to 100 (odd items answer minus 1, even items 5 minus answer, sum times 2.5). The form says that "the system" means the way of writing just used. SUS gives a number comparable with other studies; cite Brooke when you use it.
After both methods: 3 questions (easier, more enjoyable, would choose), answers camera / no difference / keyboard and mouse; the two real choices swap sides for every second participant.
The analysis script flags surveys where all 23 answers are identical, or where a reverse-worded item contradicts the positive items about the same thing by 3 points or more. Flagged surveys are listed, not hidden; `--exclude-flagged` leaves them out of the survey table. **Decide the rule before you read the results.**

## Before the first task (Phase 7)
After "Start session" the participant answers five background questions (age group, writing hand, sign language, experience with gesture interfaces, comfort with keyboard and mouse) and the facilitator ticks the consent line (the participant is 18 or older, has read or heard the information sheet below, agrees, knows the data are anonymous, and can stop at any time). There is no age option below 18 because under-18s must not take part. Nothing starts without both. Each session also records, once, the computer it ran on (browser, screen, cores) and the settings (text size, contrast, hold time, voice, signing hand) and **which build** of the app (git commit), so results can be traced to the code.

## How to run a session
The step-by-step version for the facilitator is `docs/STUDY_SCRIPT.md`.
0. Hand out the information sheet above. Before the first task choose **Silent** for the voice on screen 14 (comfort settings): some browsers read text aloud with an online voice. Check that the browser is not signed in to a personal account and that no screen recorder is running.
1. `npm run build && npm run preview` (or `npm run dev`), open `/?study=1` (add `&dev=1` only for developers). Allow the camera. The Study console is at the bottom left.
2. Type the participant number, Start session. The console says which method comes first.
3. Camera block: before the first task let the participant do the wake-up, camera check and comfort screens (not logged). "Start task" restarts the app at the context screen with their settings kept; the trial ends when the sentence is confirmed (screen 12) or you press "Participant gave up".
4. Keyboard block: a plain form opens over the app.
5. After each block the participant fills the survey; after both, the comparison.
6. Export with the CSV / JSON buttons (Trials, Scores, Survey, Comparison, Profile, Session, and all as JSON) (also visible before the next participant). Data stays in the browser (`localStorage`) until cleared; export after every session.

## Analysis (to do with real data)
No results exist yet. Do not quote any number from this document. Suggested: paired comparison of time and errors per participant (Wilcoxon signed-rank, small n), medians of the Likert scores per dimension, and the counts of the comparison questions.

## Analysis script
    python ml/analysis/study_report.py --dir exports/ --out docs/reports/study.md
reads the CSV files and writes a report: who started with which method, time / errors / attempts / success per person (median of their tasks, then paired Wilcoxon signed-rank with exact p-values up to 25 pairs and the rank-biserial effect size), the three survey dimensions, the direct comparison questions (sign test), camera speed on the participants' computers, a summary of who took part. It warns when there are too few participants (with 5 pairs the smallest possible p is 0.0625), when sessions came from different builds, when a participant lacks one method, and when sessions were recorded in a headless test browser (test data, not people). The statistics are tested against a brute-force enumeration and against scipy (`ml/tests/test_study_report.py`).

### Repeated-measures ANOVA (Phase IV rubric row "Results of the Experiments using ANOVA")
    python ml/analysis/anova_report.py --dir exports/ --out docs/RESULTS.md
Put each session's exported CSV files in its own folder (`exports/P01/` ... `exports/P05/`); the folder name becomes the participant id, so laptops that all called their participant "0" do not collide; when one laptop ran several people its later exports also hold the earlier ones, and only the rows of the folder's own number are used (a flat folder also works and uses the participant column). For every measure (time, errors, attempts per task; satisfaction, engagement, usability; SUS) it runs a one-way repeated-measures ANOVA on technique (F, df, p, partial eta squared; with 2 levels F = paired t squared, asserted by the script) and a mixed ANOVA technique (within) x order (between) for the order effect, lists every participant's values and writes one SVG per measure (a line per person plus the mean) to `docs/results/`. Pure Python; the F distribution and both ANOVAs are tested against two published worked examples (Bissonnette, 3 levels; Wendorf, 2 levels with p and partial eta squared), against scipy and statsmodels `AnovaRM` when installed (`ml/tests/test_anova_report.py`). `docs/RESULTS.md` is only written from the five real sessions; never from test data.
