import { ArLayer } from '../ar/ArLayer';
import { CalmCard } from '../face/CalmCard';
import { CamPill } from '../ui/CameraView';
import { CameraView } from '../ui/CameraView';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { CommandZone, SigningArea } from '../ui/CommandZone';
import { Hint } from '../ui/HintBar';
import { InfoList, InfoRow } from '../ui/InfoRow';
import { Message } from '../ui/Message';
import { BuilderBody } from '../ui/Builder';
import { Screen } from '../ui/Screen';
import { useAnnounceOnChange } from '../output/announcer';
import { useAlphabet } from '../ui/useAlphabet';
import { useCtx } from '../state/MachineProvider';
import { HandChip } from '../vision/bits';
import { useStrings } from '../output/strings';

export default function S06SpellReady() {
  const { hand, place, words, word, face } = useCtx();
  const { rtl } = useAlphabet();
  const strings = useStrings();
  const text = [...words, word].filter(Boolean).join(' ');
  const caption = text ? strings.showNextLetter : strings.showFirstLetter;
  useAnnounceOnChange(caption);
  return (
    <Screen
      steps={['done', 'active', 'todo', 'todo']}
      chips={
        <>
          <Chip kind="gray">Context: {place}</Chip>
          <HandChip idle />
          <Chip kind="gray">Both hands up: Help</Chip>
        </>
      }
      hints={
        <>
          <Hint gesture="open" label="Space" />
          <Hint gesture="fist" label="Delete" />
          <Hint gesture="up" label="Done" />
          <Hint gesture="down" label="Cancel" />
        </>
      }
    >
      <BuilderBody
        title="Spell your message"
        camera={
          <CameraView label="Camera preview. Waiting for your hand.">
            <CommandZone signingHand={hand} />
            <SigningArea signingHand={hand} />
            <CamPill style={{ bottom: '11.3%', top: 'auto' }}>{caption}</CamPill>
            <ArLayer />
          </CameraView>
        }
        side={
          <>
            <Card title="Your message">
              <Message text={text} caret placeholder="Your letters will appear here" rtl={rtl} />
            </Card>
            {face.calm.phase === 'active' || face.calm.phase === 'offer' ? (
              <CalmCard />
            ) : (
              <Card title="How it works">
                <InfoList>
                  <InfoRow icon="hand">
                    Sign a letter and hold it still until the ring fills.
                  </InfoRow>
                  <InfoRow icon="move">Use the command zone for space, delete and done.</InfoRow>
                  <InfoRow icon="help">Stuck? Raise both hands for help.</InfoRow>
                </InfoList>
              </Card>
            )}
          </>
        }
      />
    </Screen>
  );
}
