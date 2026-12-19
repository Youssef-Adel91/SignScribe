import { useState } from 'react';
import { Overlay } from '../ui/Overlay';
import { Icon, type IconName } from '../ui/Icon';
import type { PlaceName } from '../nlp/protocol';
import { CONTENT_ICONS, CONTENT_PLACES, GUEST, USER_ID, type ContentIcon } from './model';
import { contentStore, makeItem, useContent, usePlaceWords } from './store';
import styles from './ContentEditor.module.css';

/**
 * `/?content=1`: the facilitator's editor (keyboard and mouse, for quick setup before a session). Same store and the
 * same rules as the hand-controlled "My words" panel: create, read, update, delete a word and its icon, hide or show a
 * built-in word, reorder, undo. With `?server=ws://localhost:8787` the changes go to the server for that user.
 */
export function ContentEditor() {
  const { userId, undo, message, online, pending } = useContent();
  const [place, setPlace] = useState<PlaceName>('Clinic');
  const [user, setUser] = useState(userId);
  const [word, setWord] = useState('');
  const [icon, setIcon] = useState<ContentIcon>('doc');
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState('');
  const words = usePlaceWords(place, true);

  const submit = () => {
    if (editing) {
      const r = makeItem(word, icon);
      if ('error' in r) return setError(r.error);
      const err = contentStore.apply(
        { op: 'update', place, item: { ...r.item, id: editing } },
        `Changed to "${r.item.word}"`,
      );
      setError(err ?? '');
      if (!err) {
        setEditing(null);
        setWord('');
      }
      return;
    }
    const r = makeItem(word, icon);
    if ('error' in r) return setError(r.error);
    const err = contentStore.apply({ op: 'add', place, item: r.item }, `Added "${r.item.word}"`);
    setError(err ?? '');
    if (!err) setWord('');
  };

  return (
    <Overlay>
      <main className={styles.page} aria-labelledby="ce-title">
        <header className={styles.head}>
          <h1 id="ce-title">Words by place (facilitator)</h1>
          <p>
            {online
              ? 'Connected to the server.'
              : 'Not connected: changes are kept in this browser and sent when the server is back.'}
            {pending.length ? ` ${pending.length} change(s) waiting.` : ''} User data is never
            committed to git.
          </p>
        </header>
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            if (!USER_ID.test(user)) return setError("user: 1 to 32 letters, digits, '-' or '_'");
            setError('');
            contentStore.setUser(user);
          }}
        >
          <label>
            User{' '}
            <input value={user} onChange={(e) => setUser(e.target.value)} placeholder={GUEST} />
          </label>
          <button type="submit">Load user</button>
          <span className={styles.note}>Now editing: {userId}</span>
        </form>
        <div className={styles.row} role="tablist" aria-label="Place">
          {CONTENT_PLACES.map((p) => (
            <button
              key={p}
              role="tab"
              aria-selected={p === place}
              className={p === place ? styles.on : ''}
              onClick={() => setPlace(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label>
            Word{' '}
            <input value={word} onChange={(e) => setWord(e.target.value)} maxLength={24} required />
          </label>
          <label>
            Icon{' '}
            <select value={icon} onChange={(e) => setIcon(e.target.value as ContentIcon)}>
              {CONTENT_ICONS.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <button type="submit">{editing ? 'Save change' : 'Add word'}</button>
          {editing && (
            <button type="button" onClick={() => (setEditing(null), setWord(''))}>
              Cancel
            </button>
          )}
          <button type="button" disabled={!undo} onClick={() => contentStore.undo()}>
            Undo{undo ? `: ${undo.label}` : ''}
          </button>
        </form>
        <p role="status" className={error ? styles.error : styles.note}>
          {error || message}
        </p>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>#</th>
              <th>Word</th>
              <th>Kind</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {words.map((w, i) => (
              <tr key={w.key} className={w.hidden ? styles.dim : ''}>
                <td>{i + 1}</td>
                <td>
                  <Icon name={w.icon as IconName} size="18px" /> {w.word}
                </td>
                <td>{w.builtin ? (w.hidden ? 'built-in, hidden' : 'built-in') : 'user'}</td>
                <td className={styles.actions}>
                  <button
                    disabled={i === 0}
                    onClick={() =>
                      contentStore.apply(
                        { op: 'move', place, key: w.key, to: i - 1 },
                        `Moved "${w.word}" up`,
                      )
                    }
                  >
                    Up
                  </button>
                  <button
                    disabled={i === words.length - 1}
                    onClick={() =>
                      contentStore.apply(
                        { op: 'move', place, key: w.key, to: i + 1 },
                        `Moved "${w.word}" down`,
                      )
                    }
                  >
                    Down
                  </button>
                  {w.builtin ? (
                    <button
                      onClick={() =>
                        contentStore.apply(
                          { op: 'hide', place, word: w.word, hidden: !w.hidden },
                          w.hidden ? `Showing "${w.word}"` : `Hid "${w.word}"`,
                        )
                      }
                    >
                      {w.hidden ? 'Show' : 'Hide'}
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          setEditing(w.key);
                          setWord(w.word);
                          setIcon(w.icon as ContentIcon);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => {
                          if (window.confirm(`Delete "${w.word}"? You can undo it.`))
                            contentStore.apply(
                              { op: 'delete', place, id: w.key },
                              `Deleted "${w.word}"`,
                            );
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </main>
    </Overlay>
  );
}
