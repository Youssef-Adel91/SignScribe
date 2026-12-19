# Content by context: "My words" (Phase IV, rubric row "CRUD Content based on the Context")

Every place (Clinic, Shop, Work, Home) has a **built-in** word list: the words and picture cards in `src/data/contexts.json`. They are read only. On top of them every **user** has their own changes per place:

| Change | Built-in word | User's own word |
| --- | --- | --- |
| Create | - | add a word with an icon |
| Read | shown | shown |
| Update | - | change the word or the icon |
| Delete | **hide** it for this user (and show it again) | delete it (asks first; can be undone) |
| Reorder | yes | yes |

The **user** is the person the Bluetooth scanner recognised (`userId`, the same short label as in `tools/bluetooth/devices.json`), or `guest` when nobody is recognised. **Context link:** when the place changes (chosen on screen 04 or found by Bluetooth) or the person changes, the picture-card list on screen 10, the word line on screen 04 and the "My words" panel show the place's built-ins plus that user's words for that place, in that user's order.

## Rules (`src/content/model.ts`, shared by the app and the server)
- A word: 1 to 24 characters after trimming; letters of any script (Arabic too), spaces, apostrophes and hyphens; no digits, no markup.
- No duplicates in a place, case-insensitive, also against the built-ins (the same word in another place is fine).
- At most 40 own words per place; at most 200 users on one server.
- Icons from a fixed list (`CONTENT_ICONS`).
- Built-in words cannot be changed or deleted, only hidden.
- Every change returns a new object; undo applies the reverse change.

## Where it is stored
- **Server** (`npm run server`): one JSON file per user in `server/data/content/` (`CONTENT_DIR` to change it, empty to switch it off). A write goes to a temporary file that is then renamed, so a crash never leaves half a file. `server/data/` is **git-ignored**: it is personal data and is never committed.
- **Browser**: a copy in `localStorage` (`signscribe.content.v1.<user>`) plus the changes the server has not confirmed yet (`signscribe.content.pending.v1.<user>`). Without the server the app works from this copy. When the server comes back the waiting changes are sent once, in order; then the server's copy replaces the local one. A change the server refuses (for example a duplicate made on another computer) is dropped, not retried forever.

File format (`server/data/content/<user>.json`):

    {"version": 1,
     "Clinic": {"added": [{"id": "u1a2b3", "word": "Nurse", "icon": "heart"}], "hidden": ["water"], "order": ["u1a2b3", "doctor"]},
     "Shop": {...}, "Work": {...}, "Home": {...}}

## Socket messages (same WebSocket / TCP doors as the rest, see server/README.md)
| Message | Fields | Answer |
| --- | --- | --- |
| `content_list` | `userId` | `{type: "content", userId, content}` |
| `content_put` | `userId, place` and exactly one of `item {id, word, icon}` (add, or update when the id exists), `hide {word, hidden}`, `move {key, to}` | the user's whole content after the change |
| `content_delete` | `userId, place, itemId` | the same |

Unknown fields are refused. Python: `ServerLink.content_list / content_put / content_hide / content_delete` in `tools/common/server_link.py`.

## Using it
- **With the hand:** screen 04 (Where are you today?) has **My words**: point and hold opens the panel. In it every word has point-and-hold buttons: *Hide / Show* (built-in), *Delete* (own word; then *Yes, delete* or *Keep it*), *Up*; **Undo** reverses the last change; thumbs up, thumbs down or *Done* closes it. **New words** are spelt with the normal letter flow; on the review screen (11) **Save my words** adds the message's words that are not in the list yet to the current place.
- **Facilitator:** `/?content=1` (add `&server=ws://localhost:8787` to use the server) is a keyboard-and-mouse editor: choose a user and a place; add, edit, delete, hide/show, move up/down, undo.

## Checks
- `npx vitest run tests/content.test.ts`: rules, duplicates, hide, reorder, per-user isolation, server file store across a restart, handler messages, offline queue sent once with no duplicate, delete-confirm-undo, the panel in the machine.
- `python -m pytest tools/common/test_content_link.py`: the Python calls against the real Node server.
- By hand (E-2 to E-5 of the work order): add a word in the app with the server running, restart the server, reload: still there for that user, not for another; stop the server, add a word, start it: synced once.
