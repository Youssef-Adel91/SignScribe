import { useCtx } from '../state/MachineProvider';
import { useDwellTarget } from './targets';
import styles from './CameraOptions.module.css';

const status = {
  connecting: 'Connecting',
  live: 'Sharing locally',
  waiting: 'No subscribers',
  offline: 'Server offline',
  noCamera: 'Camera unavailable',
};

export function SharingChip() {
  const { sharing, shareStatus } = useCtx();
  const ref = useDwellTarget(sharing ? { type: 'STOP_SHARING' } : null);
  if (!sharing) return null;
  return (
    <li ref={ref} className={styles.stop} data-testid="stop-sharing">
      {status[shareStatus]} · Stop sharing
    </li>
  );
}
