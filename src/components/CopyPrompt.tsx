import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui/Icon';
import { copyText } from '../lib/clipboard';
import { recordPromptCopy, sendPromptCopyToGa4, type PromptPlacement } from '../lib/promptCopy';

/**
 * A command to paste into an agent chat, with its Copy button. Only a setup
 * prompt has a placement: its copies are counted, other commands' are not.
 */
export function CopyPrompt({ text, placement }: { text: string; placement?: PromptPlacement }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    window.clearTimeout(timer.current);
    const copied = await copyText(text);
    setState(copied ? 'copied' : 'failed');
    if (!copied) return;
    timer.current = window.setTimeout(() => setState('idle'), 6_000);
    if (placement) {
      void recordPromptCopy(placement);
      sendPromptCopyToGa4();
    }
  };

  return (
    <>
      <div className="prompt">
        <code>{text}</code>
        <button className="btn" type="button" onClick={() => void copy()}>
          <Icon name={state === 'copied' ? 'check' : 'copy'} size={18} />
          <span>{state === 'copied' ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <div role="status">
        {state === 'copied' && <p className="copy-note"><strong>Copied ✓ · Paste into your agent chat</strong></p>}
        {state === 'failed' && <p className="copy-note">Your browser blocked copying. Select the command and copy it.</p>}
      </div>
    </>
  );
}
