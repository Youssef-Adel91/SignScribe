import { useEffect, useRef } from 'react';
import { useCtx } from '../state/MachineProvider';
import { WordSender, newlyFinished } from './wordSender';

/**
 * Every word the person finishes (spelt and confirmed, a word suggestion answered, or a picture card added) goes to the
 * sentence server once, for the Unity AR app (docs/AR.md). Mounted only when a server address is set and never in the
 * comparison study, so without a server the app is unchanged.
 */
export function WordBridge({ url }: { url: string }) {
  const { words, place, alphabet, method } = useCtx();
  const sender = useRef<WordSender | null>(null);
  const seen = useRef<readonly string[]>(words);
  useEffect(() => {
    const s = new WordSender(url);
    sender.current = s;
    return () => {
      s.close();
      sender.current = null;
    };
  }, [url]);
  useEffect(() => {
    const fresh = newlyFinished(seen.current, words);
    seen.current = words;
    for (const w of fresh)
      sender.current?.send(
        w,
        place,
        alphabet === 'arabic' ? 'arsl' : 'asl',
        method === 'card' ? 'card' : 'spell',
      );
    // only a change of the words sends something; place and method are read as they are at that moment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words]);
  return null;
}
