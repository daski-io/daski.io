import { CopyPrompt } from './CopyPrompt';
import { agentPrompt } from '../lib/chains';
import type { PromptPlacement } from '../lib/promptCopy';

interface AgentPromptSectionProps {
  /** Public gateway origin of the active network; null hides the section while the network has no gateway. */
  gatewayUrl: string | null;
  siteUrl: string;
  placement: PromptPlacement;
  /** Names the service in the prompt on a service page. */
  serviceName?: string;
  intro?: string;
}

export function AgentPromptSection({ gatewayUrl, siteUrl, placement, serviceName, intro }: AgentPromptSectionProps) {
  if (gatewayUrl === null) return null;
  return (
    <>
      <h2 className="h2">Hand it to your agent</h2>
      {intro && <p className="body">{intro}</p>}
      <CopyPrompt text={agentPrompt(siteUrl, serviceName)} placement={placement} />
    </>
  );
}
