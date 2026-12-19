import { useEffect, useRef, useState } from 'react';
import { Outside } from '../ui/Overlay';
import { subscribeAction } from '../nlp/remoteAction';
import {
  OBJECT_ACTIONS,
  modelFromTemplates,
  objectActions,
  onObjectSegment,
  templatesFile,
  type ObjectAction,
} from '../cards/trackActions';

/**
 * `?objects=1` (researcher tool, keyboard and mouse, like ?collect=1): records picture-card movements as $P templates
 * and counts live hits. Go to screen 10, hold a printed card still, make the movement, hold still again.
 * 1. Record: choose the action, make it 5 times; every finished movement is one take. Download = one file per person
 *    (data: keep it on the team drive, never in git). Evaluate: python tools/dollarpy/evaluate_actions.py a.json b.json
 * 2. Live: load a templates file, then count hits out of 10 per action and false triggers with the card held still.
 */
export function ObjectActionsPanel() {
  const [label, setLabel] = useState<ObjectAction>('swipe_right');
  const [person, setPerson] = useState('p1');
  const [recording, setRecording] = useState(true);
  const [takes, setTakes] = useState<{ label: ObjectAction; points: [number, number][] }[]>([]);
  const [model, setModel] = useState('built-in prototypes (not recorded from people)');
  const [seen, setSeen] = useState<string[]>([]);
  const state = useRef({ label, recording });
  state.current = { label, recording };

  useEffect(
    () =>
      onObjectSegment((seg) => {
        if (state.current.recording)
          setTakes((t) => [...t, { label: state.current.label, points: seg }]);
      }),
    [],
  );
  useEffect(
    () =>
      subscribeAction((a) => {
        if (a && a.kind === 'object')
          setSeen((s) => [
            ...s.slice(-19),
            `${a.name} ${a.score.toFixed(2)}${a.acted ? '' : ` (${a.note})`}`,
          ]);
      }),
    [],
  );
  const count = (l: ObjectAction) => takes.filter((t) => t.label === l).length;
  const download = () => {
    const blob = new Blob([JSON.stringify(templatesFile(takes, person))], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${person}_objects.json`;
    a.click();
  };
  const box: React.CSSProperties = {
    position: 'fixed',
    left: 12,
    bottom: 12,
    zIndex: 950,
    width: 340,
    background: '#fff',
    color: '#111',
    border: '2px solid #0f766e',
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    display: 'grid',
    gap: 6,
  };
  return (
    <Outside>
      <section style={box} aria-label="Object actions recorder" data-testid="objects-panel">
        <strong>Object actions (researcher, screen 10)</strong>
        <label>
          Person{' '}
          <input
            value={person}
            onChange={(e) => setPerson(e.target.value.replace(/[^A-Za-z0-9_-]/g, ''))}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={recording}
            onChange={(e) => setRecording(e.target.checked)}
          />{' '}
          record every movement as a take
        </label>
        <div>
          {OBJECT_ACTIONS.map((l) => (
            <label key={l} style={{ marginRight: 8 }}>
              <input type="radio" checked={label === l} onChange={() => setLabel(l)} /> {l} (
              {count(l)})
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button onClick={() => setTakes((t) => t.slice(0, -1))} disabled={!takes.length}>
            Drop last take
          </button>
          <button onClick={download} disabled={!takes.length}>
            Download {takes.length} takes
          </button>
          <label>
            Load templates{' '}
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  objectActions.setModel(modelFromTemplates(JSON.parse(await f.text())));
                  setModel(`${f.name} (recorded)`);
                } catch (err) {
                  setModel(`not loaded: ${(err as Error).message}`);
                }
              }}
            />
          </label>
        </div>
        <span>Recogniser: {model}</span>
        <span>Last actions: {seen.slice(-6).join(' · ') || 'none yet'}</span>
      </section>
    </Outside>
  );
}
