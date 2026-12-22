# Facilitator script: one session (about 30 minutes)

**Hand pointing against eye pointing. No keyboard in the tasks**; the mouse is only for the Study console and the questionnaires.

Person E owns this script. Every facilitator follows it word for word, so the five sessions are the same. Background and
the information sheet: `docs/STUDY.md`. **Never put exports, consent sheets or notes in git.**

## A. Once per computer
1. The same build for everyone (the commit is written into every export). PowerShell, in the repository:

       git fetch origin
       git checkout phase4/E-object-actions
       git pull
       npm ci
       npm run models
       npm run build
       npm run preview

   `public/models/cards.onnx` must **not** exist when you build (no card detector in the study).
   `npm run models` must say that `face_landmarker.task` is saved: without it there is no eye pointer.
2. Open `http://localhost:4173/?content=1` in Chrome. Add **Bag** to Shop, **Water** to Home, **Food** to Home. Leave the user
   as `guest`. Use the same browser and the same address (port 4173) for the session: the words are kept per address.
3. Open `http://localhost:4173/?study=1&second=eyes`. Nothing else in the address. Make the window full screen (F11). No screen recorder, no Python
   camera tool, no other tab that uses the camera.
4. Do one practice run yourself with participant number **97** (eyes first) to the end of the first eye task.
   Reload the page. Never use the exports of 97 and 98.

## B. Before the participant starts (5 minutes)
1. The participant is 18 or older. **P01 to P04 are team members, P05 is the person from outside** (docs/STUDY.md says what this
   means for the results). Give them the information sheet and let them read it. Somebody else is always the
   facilitator. Not in the same room: a **phone call without video** (a video call would take the camera); the facilitator reads the
   sentences, the participant presses the console buttons.
2. They sign the consent sheet. Write only the participant number on it (P01 to P05).
3. Say: *"We are testing the program, not you. You will write three short messages by pointing with your hand
   and three by looking at the words. After each method there is a questionnaire. You can stop at any time."*
4. Seat them about 60 to 80 cm from the camera, light from the front, not a window behind, one person in the
   picture. Glasses: note it.
5. In the Study console type the number (1 for P01 ... 5 for P05) and press **Start session**. They answer the background
   questions themselves; you tick the consent line.

| Person | Number | First | Second |
| --- | --- | --- | --- |
| P01 | 1 | eyes, set A | hand, set B |
| P02 | 2 | hand, set B | eyes, set A |
| P03 | 3 | eyes, set B | hand, set A |
| P04 | 4 | hand, set A | eyes, set B |
| P05 | 5 | eyes, set A | hand, set B |

The app chooses the order from the number. Do not change it.

## C. Practice and calibration (not timed)
### Before the first block (3 minutes)
1. Let them do screens 01 to 14: open hand for 2 s, camera check, preferences, comfort. Choose **Silent** on screen 14.
2. Show the three gestures: point and hold = choose, thumbs up = yes / next, thumbs down = no / back.
3. Let them practise pointing on the comfort screen. (In the hand block the eyes choose nothing.)

### Before the eye block (3 minutes)
1. In the Study console press **Calibrate the eyes**. They keep the head still and look at each of the 16 dots until it moves (about 40 s).
2. Press **Accuracy test** and let them look at the 9 dots. The console then shows "error about ... px". Do it for everybody: the number goes
   into the export. It must be done, or Start task stays
   grey. Above 250 px: better light on the face, sit still, calibrate **once** more. Then go on, whatever the number is.
3. Explain: *"Look at the word you want until it is chosen. If two or three words come up big, look at the right one. Your hand cannot
   choose now, but thumbs up still means next and thumbs down means back. Keep your head where it is."*
4. "The person moved": sit as before. If it does not clear, calibrate again before the next task.

## D. The tasks
Read each sentence aloud, then press **Start task**. The time runs from that click until the sentence is accepted.

| Task | Say |
| --- | --- |
| A1 | "You are at the clinic. Say that you need the doctor and help." (DOCTOR, HELP) |
| A2 | "You are in a shop. Ask for the price of a bag." (PRICE, BAG) |
| A3 | "You are at home. Ask for water and your medicine." (WATER, MEDICINE) |
| B1 | "You are at home. Say something about food and your family." (FOOD, FAMILY) |
| B2 | "You are in a shop. Say something about the size and that you want to pay." (SIZE, PAY) |
| B3 | "You are at work. Say something about the meeting and a break." (MEETING, BREAK) |

- Both techniques: choose the place, thumbs up, *Show a picture card*, thumbs up, choose both words, thumbs up, check the
  sentence, thumbs up. (No printed cards are used: the words are tiles on the screen.) Keep the thumb up for a second, away from
  the face, with the other fingers closed. The trial ends by itself on the share screen.
- Do not help while the clock runs. If they ask, say once: *"Do what you think is right."* If they are stuck for 3 minutes, press
  **Participant gave up** (earlier only if they ask to stop). That is a valid result.

## E. The questionnaires
The form opens after each block; at the end there are three comparison questions. The participant fills them in alone. Do not
explain what an answer "should" be; if a word is unclear, explain the word only.

## F. Export (before anything else)
1. Press all seven export buttons: Trials, Survey, Comparison, Scores, Profile, Session, All as JSON.
2. Put the files in a folder named after the participant: `exports/P01/` ... `exports/P05/`.
3. Check: `python ml/analysis/study_report.py --dir exports/P01` must run without an error and show both
   techniques.
4. Only then press **Next participant**. Give the folder to Person E on the team drive.

One laptop for several people: its later exports also contain the earlier people. That is fine:
`anova_report.py` keeps only the rows with the number of the folder, so **the folder number must be the number you typed**.

## G. When something breaks
| Problem | Do |
| --- | --- |
| "The camera gave no picture" | Close every other program and tab that uses the camera, reload, start the session again with the same number; note it |
| The eyes choose the wrong word | That is a result. The tile "Delete last word" takes it back. Do not recalibrate during a timed task |
| The Start task button stays grey in the eye block | Calibrate the eyes and do the accuracy test first. "nomodel": run `npm run models`, build again |
| The hand is not followed | More light from the front, closer, sleeve up. Do not change the settings during a timed task |
| The page was closed or reloaded in the middle | Export what is there, note it, keep it. Do not repeat the session with the same person as if it were the first |
| Wrong number typed | Before the first task: reload and type it again. Later: finish, export, and write the real order in the notes |
| The participant wants to stop | Stop at once. Ask if the data may be kept. If not, delete them |

Never edit an export by hand. A session that went wrong is kept and marked in the notes, not deleted.

## H. Session notes (one line each, on the team drive)
Participant number, facilitator, date and time, computer, light, anything that went wrong.

## I. After the fifth session

    python ml/analysis/anova_report.py --dir exports/ --out docs/RESULTS.md --team P01 P02 P03 P04
