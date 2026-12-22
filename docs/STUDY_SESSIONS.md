## Notes on the sessions

Hand pointing against eye pointing (`/?study=1&second=eyes`), 2026-12-22 and 2026-12-23, app version df94bbe. Three participants are team members (P01, P02, P03); P04 and P05 are not.

| session | what happened | what was done |
| --- | --- | --- |
| P01 | Did the session twice. In the first run the first two eye tasks ran with an eye error of 416 px without calibrating again, and were given up after 111 s and 33 s instead of 3 minutes. Had also done practice runs (97, 98) before. | The second run is used. This was decided when only P01's sessions had been collected. The first run is reported below. |
| P02 | Complete. Eye error 257 px, just above the limit of 250. | Used as it is. |
| P03 | Typed number 2 instead of 3 and restarted before the first task. The camera ran at about 10 pictures per second in the eye part. | Only the number was corrected. |
| P04 | Typed number 2 instead of 4. The first two eye tasks ran with an eye error of 827 px; one of them was given up after 100 s. All three eye tasks were given up. | Only the number was corrected. Kept: a failed session is also a result. |
| P05 | Started four times. Only the last run has both techniques. It ran with an eye error of 392 px without calibrating again. The person had practised nine eye tasks in the earlier runs. | The only complete run is used. |

Not as planned in `docs/STUDY.md`: the team members ran the session alone with a written guide, without a facilitator; two people
had more practice than the others; three people started with the hand and two with the eyes; everybody had task set A with
the eyes and set B with the hand, so a difference between the two sets cannot be separated from the difference between the techniques.

### Does the choice of the session matter? Yes, for two measures

The same analysis with the other runs (`python ml/analysis/anova_report.py` on the changed folders):

| measure | p, as reported | p, with P01's first run | p, with P05's first eye tasks |
| --- | --- | --- | --- |
| time per task | 0.063 | **0.039** | 0.061 |
| tasks done correctly | 0.109 | 0.080 | 0.108 |
| satisfaction | **0.019** | 0.060 | **0.019** |
| engagement | 0.384 | 0.347 | 0.384 |
| usability | 0.099 | 0.491 | 0.099 |
| SUS | 0.219 | 0.208 | 0.219 |

The direction is the same every time: the hand was faster, more tasks were correct and people were more satisfied. Which difference
is below 0.05 changes with one person's session. Several measures were also tested at once, without a correction. So the results
are a pilot: a consistent direction, not a proof.

### A finding about the design

All 11 wrong sentences that were sent in these sessions had one of the two words missing, and in every one of them "Delete last word" had been
used. It happened with both techniques. The tile is probably chosen by accident. Suggested: a longer hold for Delete, more distance
from the words, and a warning when the sentence has only one word.
