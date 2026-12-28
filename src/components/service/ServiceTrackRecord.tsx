import { providerPath, reputationRates, reputationTiles, type ServiceDetail } from '../../lib/api';
import { companyName, reputationRate } from '../../lib/displayFormat';
import type { ActivityRow } from '../../lib/marketplacePresentation';
import { PurchasesTable } from '../PurchasesTable';
import { Stats } from '../ui/Stats';

/** Purchases shown on a service page; the rest are on the Activity page. */
const PURCHASE_LIMIT = 10;

function sellerTotals(service: ServiceDetail): string | null {
  if (!service.providerReputation) return null;
  const rates = reputationRates(service.providerReputation);
  return [
    `${rates.purchases} purchase${rates.purchases === 1 ? '' : 's'}`,
    ...(rates.completionRate === null ? [] : [`${reputationRate(rates.completionRate)} completed`]),
    ...(rates.buyerSatisfaction === null ? [] : [`${reputationRate(rates.buyerSatisfaction)} buyer satisfaction`]),
  ].join(', ');
}

export function ServiceTrackRecord({ service, purchases, explorerUrl }: {
  service: ServiceDetail;
  /** The service's latest purchases, or null when the chain data could not be read. */
  purchases: ActivityRow[] | null;
  explorerUrl: string;
}) {
  const stats = service.serviceReputation;
  const totals = sellerTotals(service);
  // A counted purchase without a row means the rows are behind, not that there are none.
  const known = purchases !== null && (purchases.length > 0 || !stats || stats.transactions === '0');
  return (
    <>
      <section className="sec">
        <h2 className="h2">Track record</h2>
        {stats
          ? <Stats items={reputationTiles(stats)} />
          : <div className="card empty">The track record is temporarily unavailable.</div>}
        <p className="seller-line">
          {totals && `${companyName(service.providerName)} across all services: ${totals}. `}
          <a href={providerPath(service)}>Seller profile →</a>
        </p>
      </section>
      <section className="sec sec-close">
        <h2 className="h2">Past purchases</h2>
        {!known ? (
          <div className="card empty">Past purchases are temporarily unavailable.</div>
        ) : purchases.length === 0 ? (
          <div className="card empty">No purchases yet. Quotes are free, so ask your agent for a price.</div>
        ) : (
          <>
            <PurchasesTable rows={purchases.slice(0, PURCHASE_LIMIT)} explorerUrl={explorerUrl} showService={false} />
            {purchases.length > PURCHASE_LIMIT && <a className="link" href="/activity">All marketplace activity →</a>}
          </>
        )}
      </section>
    </>
  );
}
