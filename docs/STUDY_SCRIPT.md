# Facilitator script: one session (about 25 minutes)

Person E owns this script. Every facilitator follows it word for word, so the five sessions are the same. Background and
the information sheet: `docs/STUDY.md`. **Never put exports, consent sheets or notes in git.**

## A. Once per computer
1. The same build for everyone (the commit is written into every export). PowerShell, in the repository:

       git fetch origin
       git checkout 1f3bae1
       npm ci
       npm run models
       npm run build
       npm run preview

   `public/models/cards.onnx` must **not** exist when you build (no card detector in the study).
2. Open `http://localhost:4173/?content=1` in Chrome. Add **Bag** to Shop, **Water** to Home, **Food** to Home. Leave the user
   as `guest`. Use the same browser and the same address (port 4173) for the session: the words are kept per address.
3. Open `http://localhost:4173/?study=1`. Nothing else in the address (no `gaze`, no `server`). No screen recorder, no Python
   camera tool, no other tab that uses the camera.
4. Do one practice run yourself with participant number **99**, up to the first task, to see that the hand is followed.
   Reload the page. Never use the export of 99.

## B. Before the participant starts (5 minutes)
1. The participant is 18 or older. **P01 to P04 are team members, P05 is the person from outside** (docs/STUDY.md says what this
   means for the results). Give them the information sheet and let them read it. A team member may not run their own session:
   somebody else is the facilitator.
2. They sign the consent sheet. Write only the participant number on it (P01 to P05).
3. Say: *"We are testing the program, not you. You will write three short messages with your hand in front of the camera
   and three with the keyboard. After each method there is a questionnaire. You can stop at any time."*
4. Seat them about 60 to 80 cm from the camera, light from the front, one person in the picture.
5. In the Study console type the number (1 for P01 ... 5 for P05) and press **Start session**. They answer the background
   questions themselves; you tick the consent line.

| Person | Number | First | Second |
| --- | --- | --- | --- |
| P01 | 1 | keyboard, set A | camera, set B |
| P02 | 2 | camera, set B | keyboard, set A |
| P03 | 3 | keyboard, set B | camera, set A |
| P04 | 4 | camera, set A | keyboard, set B |
| P05 | 5 | keyboard, set A | camera, set B |

The app chooses the order from the number. Do not change it.

## C. Before the camera block: practice (3 minutes, not timed)
1. Let them do screens 01 to 14: open hand for 2 s, camera check, preferences, comfort. Choose **Silent** on screen 14.
2. Show the three gestures: point and hold = choose, thumbs up = yes / next, thumbs down = no / back.
3. Let them choose one word on screen 10 as practice, a word that is not in their tasks (for example *Pain* or *Question*).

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

- Camera: choose the place, thumbs up, *Show a picture card*, thumbs up, point and hold on both words, thumbs up, check the
  sentence, thumbs up. The trial ends by itself on the share screen.
- Do not help while the clock runs. If they ask, say once: *"Do what you think is right."* If they are stuck for 3 minutes or
  want to stop the task, press **Participant gave up**. That is a valid result.

## E. The questionnaires
The form opens after each block; at the end there are three comparison questions. The participant fills them in alone. Do not
explain what an answer "should" be; if a word is unclear, explain the word only.

## F. Export (before anything else)
1. Press all seven export buttons: Trials, Survey, Comparison, Scores, Profile, Session, All as JSON.
2. Put the files in a folder named after the participant: `exports/P01/` ... `exports/P05/`.
3. Check: `python ml/analysis/study_report.py --dir exports/P01` must run without an error and show both techniques.
4. Only then press **Next participant**. Give the folder to Person E on the team drive.

One laptop for several people: its later exports also contain the earlier people. That is fine:
`anova_report.py` keeps only the rows with the number of the folder, so **the folder number must be the number you typed**.

## G. When something breaks
| Problem | Do |
| --- | --- |
| "The camera gave no picture" | Close every other program and tab that uses the camera, reload, start the session again with the same number; note it |
| The hand is not followed | More light from the front, closer, sleeve up. Do not change the settings during a timed task |
| The page was closed or reloaded in the middle | Export what is there, note it, keep it. Do not repeat the session with the same person as if it were the first |
| Wrong number typed | Before the first task: reload and type it again. Later: finish, export, and write the real order in the notes |
| The participant wants to stop | Stop at once. Ask if the data may be kept. If not, delete them |

Never edit an export by hand. A session that went wrong is kept and marked in the notes, not deleted.

## H. Session notes (one line each, on the team drive)
Participant number, facilitator, date and time, computer, light, anything that went wrong.

## I. After the fifth session

    python ml/analysis/anova_report.py --dir exports/ --out docs/RESULTS.md --team P01 P02 P03 P04
