import { useCtx } from '../state/MachineProvider';
import { Card } from '../ui/Card';
import { Tile } from '../ui/Tile';
import styles from './CalmCard.module.css';

export function CalmCard() {
  const active = useCtx().face.calm.phase === 'active';
  return (
    <Card title={active ? 'Calm mode' : 'Try calm mode?'}>
      <p className={styles.explain}>
        {active
          ? 'Take your time. Hold a little longer to choose. You’ll see one letter suggestion.'
          : 'The camera guessed frustration after a missed sign. It could be wrong. Want bigger controls and more time?'}
      </p>
      <ul className={styles.actions}>
        {active ? (
          <>
            <Tile title="Space" size="sm" dwell={{ type: 'SPACE' }} />
            <Tile title="Delete" size="sm" dwell={{ type: 'DELETE' }} />
          </>
        ) : (
          <Tile title="Try it" size="xs" dwell={{ type: 'CALM', accept: true }} />
        )}
        <Tile
          title={active ? 'Undo calm mode' : 'Dismiss'}
          size="xs"
          dwell={{ type: 'CALM', accept: false }}
        />
      </ul>
    </Card>
  );
}
