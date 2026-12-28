import { providerIdentityUrl, type ServiceDetail } from '../../lib/api';
import { providerOwnsLegalPages } from '../../lib/legalLinks';
import { ServiceSkillsTable } from './ServiceSkillsTable';

const shown = (url: string) => url.replace(/^https:\/\//, '');

/**
 * Two sections closed on arrival, and the closing links. Native <details>
 * keeps their content in the page for agents that read it without scripts.
 */
export function ServiceFolds({ service, siteUrl, gatewayUrl }: {
  service: ServiceDetail;
  siteUrl: string;
  gatewayUrl: string | null;
}) {
  const before = service.listing.beforeYouBuy;
  const identityUrl = providerIdentityUrl(service.agentCardUrl);
  const setupUrl = `${siteUrl}/skills/setup.md`;
  // A provider without pages of its own names Daski's: they are shown as Daski's.
  const owns = providerOwnsLegalPages(service.legal);
  return (
    <section className="sec sec-folds">
      {before && (
        <details className="fold">
          <summary>Before you buy</summary>
          <div className="fold-in">
            <Points title="Your agent will ask you for:" points={before.asksFor} />
            <Points title="Good to know:" points={before.goodToKnow} />
          </div>
        </details>
      )}
      <details className="fold" id="for-agents">
        <summary>For AI agents</summary>
        <div className="fold-in">
          <dl className="kv">
            {gatewayUrl && (
              <>
                <dt>Setup guide</dt><dd><a href={setupUrl}>{setupUrl}</a></dd>
                <dt>MCP endpoint</dt><dd>{`${siteUrl}/mcp`}</dd>
              </>
            )}
            <dt>Service specification (JSON)</dt>
            <dd><a href={service.agentCardUrl}>{shown(service.agentCardUrl)}</a></dd>
            {identityUrl && (
              <>
                <dt>Provider identity (JSON)</dt>
                <dd><a href={identityUrl}>{shown(identityUrl)}</a></dd>
              </>
            )}
            <dt>Provider agent ID</dt><dd>{service.providerAgentId}</dd>
            <dt>Service ID</dt><dd>{service.serviceId}</dd>
          </dl>
          <ServiceSkillsTable service={service} />
        </div>
      </details>
      <div className="terms">
        <a href="/help">Order help</a>
        <a href={service.legal.providerTermsUrl} rel="noreferrer nofollow">{owns.terms ? 'Seller terms' : 'Daski Terms of Use'}</a>
        <a href={service.legal.providerPrivacyUrl} rel="noreferrer nofollow">{owns.privacy ? 'Seller privacy' : 'Daski Privacy Policy'}</a>
      </div>
    </section>
  );
}

function Points({ title, points }: { title: string; points: readonly string[] }) {
  if (points.length === 0) return null;
  return (
    <>
      <p className="body bul-title">{title}</p>
      <ul className="bul">{points.map((point) => <li key={point}>{point}</li>)}</ul>
    </>
  );
}
