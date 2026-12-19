# Heuristic evaluation: template (copy this file)

Copy this file to `docs/heuristic/<your screens>.md` (for example `docs/heuristic/S04-S05-S06.md`), fill it in, and open it in
your pull request. Person B merges all five files into `docs/HEURISTIC_EVALUATION.md`. Do not change the columns: the merge
reads them as they are.

## About this evaluation

| Field | Value |
| --- | --- |
| Evaluator (name and letter) | |
| Screens | |
| Date | |
| App build (commit) | the fixed commit named in the team overview |
| Machine, browser, camera | |
| Text sizes tried | normal and large (both are required) |
| Input used | real camera / Wizard of Oz (`/?woz=1`) / both |

## The seven rules (Lab 2), one question each

Ask each question on every screen you evaluate. If the answer is "yes", write "no problem" in the table. If it is "no" or
"partly", write a finding.

| # | Rule | The question to ask on the screen |
| --- | --- | --- |
| R1 | Navigation | Can the person tell where they are, go back one step, and reach help (both hands up) from this screen? |
| R2 | Familiarity | Do the words, icons and gestures match what a signer already knows, without the team explaining them? |
| R3 | Consistency | Does the same gesture do the same thing here as on the other screens, and do the hints say the same thing in the same place? |
| R4 | Error Prevention | Is a wrong gesture or a wrong choice hard to make here, and is it easy to undo when it happens? |
| R5 | Feedback | Does the screen show at once (ring, chip, text, sound) what it understood from the hand? |
| R6 | Visual Clarity | Can the main text and the camera be read at one metre, at normal and at large text, without clutter? |
| R7 | Flexibility & Efficiency | Can someone who knows the app go faster (shorter hold, skip a step), and can a slower person take their time? |

## Severity scale

| Value | Meaning |
| --- | --- |
| 0 | Not a usability problem |
| 1 | Cosmetic: fix only if there is time |
| 2 | Minor: low priority |
| 3 | Major: important to fix |
| 4 | Blocks the task: must be fixed before the study |

## Findings

One row for every rule on every screen: seven rows per screen. For "no problem", leave Severity at 0 and the other columns at `-`.
A screenshot name is `S<screen>-R<rule>-<short>.png`; screenshots go on the team's private drive, not into git, if a person's face
or hand is visible.

| Screen | Rule | Finding (what, where) | Severity 0-4 | Screenshot | Fix status |
| --- | --- | --- | --- | --- | --- |
| S04 Context | R1 Navigation | no problem | 0 | - | - |
| S04 Context | R2 Familiarity | | | | |
| S04 Context | R3 Consistency | | | | |
| S04 Context | R4 Error Prevention | | | | |
| S04 Context | R5 Feedback | | | | |
| S04 Context | R6 Visual Clarity | | | | |
| S04 Context | R7 Flexibility & Efficiency | | | | |

Fix status is one of: `open`, `fixed in <commit or PR>`, `won't fix: <reason>`.

## Screen names

Use these names so the merged table sorts the same for everyone.

| Screen | Name |
| --- | --- |
| S01 | Welcome |
| S02 | Camera check |
| S03 | Preferences |
| S04 | Context |
| S05 | Method |
| S06 | Spell ready |
| S07 | Spell recognizing |
| S08 | Hand lost |
| S09 | Word suggestion |
| S10 | Picture card |
| S11 | Review sentence |
| S12 | Share |
| S13 | Gesture guide |
| S14 | Comfort settings |

Every screen must be evaluated by at least one person, and S04 and S10 by two people, working without seeing each other's file
first. That is how the merged report can say which findings two people found on their own.

## Before you hand it in

- [ ] Seven rows for every screen of yours
- [ ] Every finding has a severity and a screenshot name
- [ ] Tried at normal and at large text
- [ ] No photo of a face in git
