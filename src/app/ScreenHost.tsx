import { useEffect } from 'react';
import { SCREENS } from '../screens';
import { SCREEN_NAMES } from '../state/machine';
import { Machine, useScreenNumber } from '../state/MachineProvider';
import { WordsScreen } from '../content/WordsScreen';
import { useAnnounce } from '../output/announcer';

/** Shows the one screen the state machine says is current. Nothing else decides this. */
export function ScreenHost() {
  const n = useScreenNumber();
  const announce = useAnnounce();
  const name = SCREEN_NAMES[n - 1];
  useEffect(() => {
    document.title = `${name} · SignScribe`;
    announce(`${name}`, { speak: false }); // read aloud by the screen's own caption, not here
  }, [n, name, announce]);
  const words = Machine.useSelector((s) => s.context.overlay === 'words');
  const Current = SCREENS[n - 1];
  if (words)
    return (
      <div key="words" data-screen={n} data-panel="my-words" className="screen-root">
        <WordsScreen />
      </div>
    );
  return (
    <div key={n} data-screen={n} className="screen-root">
      <Current />
    </div>
  );
}
