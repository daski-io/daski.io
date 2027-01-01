import {
  providerIdentityUrl,
  reputationRates,
  servicePath,
  type ProviderDetail,
  type StandardRailMetadata,
} from '../lib/api';
import { PurchasesTable } from '../components/PurchasesTable';
import { CompanyLogo } from '../components/ui/Company';
import { Stats } from '../components/ui/Stats';
import { atomicUsdcCents, groupThousands, reputationRate } from '../lib/displayFormat';
import { providerOwnsLegalPages } from '../lib/legalLinks';
import { purchaseRow } from '../lib/marketplacePresentation';
import { priceLabel, pricesTaxNote } from '../lib/price';
import { providerProfilePresentation } from '../lib/providerPresentation';

/** Purchases shown on a seller's page; the rest are on the Activity page. */
const PURCHASE_LIMIT = 5;

interface ProviderProfilePageProps {
  provider: ProviderDetail;
  metadata: StandardRailMetadata | null;
  /** Block explorer origin of the active network. */
  explorerUrl: string;
  chainDataUnavailable?: boolean;
}

export function ProviderProfilePage({
  provider,
  metadata,
  explorerUrl,
  chainDataUnavailable = false,
}: ProviderProfilePageProps) {
  const { reputation, services, purchases } = providerProfilePresentation(provider, metadata);
  const satisfaction = reputation
    ? reputation.valueWeightedBuyerSatisfactionRate ?? reputation.buyerSatisfactionRate
    : null;
  const owns = providerOwnsLegalPages(provider.legal);
  const identityUrl = providerIdentityUrl(provider.agentCardUrl);

  const taxNote = pricesTaxNote(services.map(({ service }) => service.price));

  return (
    <div className="wrap">
      <a className="back" href="/">← All services</a>
      <div className="svcp-title seller-title">
        <CompanyLogo name={provider.providerName} logoUrl={provider.providerLogoUrl} big />
        <h1>{provider.providerName}</h1>
      </div>
      <p className="svcp-lead">
        {provider.services.length} live service{provider.services.length === 1 ? '' : 's'} available
        to AI agents through the Daski marketplace.
      </p>
      <div className="terms">
        {provider.providerWebsiteUrl ? (
          <ExternalLink href={provider.providerWebsiteUrl} provided>Website</ExternalLink>
        ) : null}
        <ExternalLink href={provider.legal.providerTermsUrl} provided>{owns.terms ? 'Terms' : 'Daski Terms of Use'}</ExternalLink>
        <ExternalLink href={provider.legal.providerPrivacyUrl} provided>{owns.privacy ? 'Privacy' : 'Daski Privacy Policy'}</ExternalLink>
        {identityUrl && <ExternalLink href={identityUrl}>Provider identity (JSON)</ExternalLink>}
      </div>
      <div className="seller-stats">
        <Stats
          items={[
            { label: 'Purchases', value: reputation ? groupThousands(reputation.transactionCount) : '–' },
            { label: 'Sales', value: reputation ? `${atomicUsdcCents(reputation.totalPaid)} USDC` : '–' },
            { label: 'Completion rate', value: reputationRate(reputation?.completionRate ?? null) },
            { label: 'Buyer satisfaction', value: reputationRate(satisfaction) },
          ]}
        />
      </div>
      {chainDataUnavailable && (
        <div role="status" className="card notice">
          On-chain marketplace data is temporarily unavailable. Provider identity and live
          services are still shown from the gateway catalog.
        </div>
      )}

      <section className="sec">
        <h2 className="h2">Services</h2>
        <div className="t-box">
          <table className="t t-slim">
            <thead>
              <tr>
                <th scope="col" style={{ width: '44%' }}>Service</th>
                <th scope="col" style={{ width: '38%' }}>Price</th>
                <th scope="col" style={{ width: '18%' }}>Sold</th>
              </tr>
            </thead>
            <tbody>
              {services.map(({ service, reputation: sold }) => (
                <tr key={service.serviceId}>
                  <th scope="row"><a href={servicePath(service)}>{service.name}</a></th>
                  <td>{priceLabel(service.price)}</td>
                  <td>{sold
                    ? groupThousands(sold.transactionCount)
                    : service.serviceReputation
                      ? groupThousands(reputationRates(service.serviceReputation).purchases)
                      : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {taxNote && <p className="tax-note">{taxNote}</p>}
      </section>

      <section className="sec">
        <h2 className="h2">Recent purchases</h2>
        {purchases.length > 0 ? (
          <PurchasesTable rows={purchases.slice(0, PURCHASE_LIMIT).map(purchaseRow)} explorerUrl={explorerUrl} />
        ) : (
          <div className="card empty">
            {chainDataUnavailable ? 'Recent purchases are temporarily unavailable.' : 'No purchases yet.'}
          </div>
        )}
        <a className="link" href="/activity">All marketplace activity →</a>
      </section>
    </div>
  );
}

// Addresses a provider sets itself are not endorsed for search engines (nofollow).
function ExternalLink({ href, provided = false, children }: {
  href: string;
  provided?: boolean;
  children: string;
}) {
  return (
    <a href={href} target="_blank" rel={provided ? 'noreferrer nofollow' : 'noreferrer'}>
      {children} ↗
    </a>
  );
}
