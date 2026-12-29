import { useEffect, useRef, useState } from 'react';
import { PurchasesTable } from '../components/PurchasesTable';
import { Stats } from '../components/ui/Stats';
import { getRailMetadata } from '../lib/api';
import type { NetworkView } from '../lib/chains';
import { groupThousands } from '../lib/displayFormat';
import { activityView, type ActivityView } from '../lib/marketplacePresentation';

const REFRESH_MS = 30_000;

export function ActivityPage({
  network,
  initialView = null,
  initialFetchedAt = null,
  initialError = null,
}: {
  network: NetworkView;
  initialView?: ActivityView | null;
  initialFetchedAt?: number | null;
  initialError?: string | null;
}) {
  const { gatewayUrl, chainId } = network;
  // A network without a gateway has nothing to poll: the page shows its empty
  // states rather than the unavailable state, which is reserved for a gateway
  // that exists but does not answer.
  const unpublished = gatewayUrl === null;
  const [view, setView] = useState(initialView);
  const [loading, setLoading] = useState(
    !unpublished && initialView === null && initialError === null,
  );
  const [error, setError] = useState(initialError);
  const reportedRefreshError = useRef(false);

  useEffect(() => {
    if (gatewayUrl === null) return;
    const target = { url: gatewayUrl, chainId };
    let cancelled = false;
    const load = async () => {
      try {
        const next = activityView(await getRailMetadata(target));
        if (!cancelled) {
          setView(next);
          setError(null);
          reportedRefreshError.current = false;
        }
      } catch (loadError) {
        if (!cancelled) {
          setError('Live chain data is temporarily unavailable.');
          if (!reportedRefreshError.current) {
            console.error('Failed to refresh verified chain metadata', loadError);
            reportedRefreshError.current = true;
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    // The server renders from a cached snapshot. Refresh right away when that
    // snapshot is older than one polling interval so the numbers catch up.
    const stale = initialFetchedAt === null || Date.now() - initialFetchedAt >= REFRESH_MS;
    if (!initialView || stale) void load();
    const refreshTimer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [gatewayUrl, chainId, initialView, initialFetchedAt]);

  // What the page shows while it has no figures: none exist yet, or they could not be read.
  const missing = unpublished ? '0' : '–';
  const purchases = view?.purchases ?? [];

  return (
    <>
      <section className="hero">
        <h1>What&apos;s happening on <span className="hl">the marketplace.</span></h1>
        <p>Public marketplace activity: the latest purchases agents have made on Daski.</p>
        {error && <DataStatus hasVerifiedData={view !== null} />}
      </section>
      <Stats
        items={[
          { label: 'Services', value: view ? groupThousands(view.serviceCount) : missing },
          { label: 'Purchases', value: view ? groupThousands(view.transactionCount) : missing },
          { label: 'Total spent', value: view ? `${view.totalPaid} USDC` : unpublished ? '0.00 USDC' : '–' },
        ]}
      />
      <section className="sec sec-folds">
        <h2 className="h2">Latest purchases</h2>
        {purchases.length > 0 ? (
          <PurchasesTable rows={purchases} explorerUrl={network.explorerUrl} />
        ) : (
          <div className="card empty">
            {view || unpublished
              ? 'No finalized paid activity yet.'
              : loading ? 'Loading…' : 'Live chain data is unavailable. Retrying automatically…'}
          </div>
        )}
      </section>
    </>
  );
}

function DataStatus({ hasVerifiedData }: { hasVerifiedData: boolean }) {
  return (
    <div role="status" className="card notice">
      <strong>{hasVerifiedData ? 'Live refresh delayed.' : 'Chain data unavailable.'}</strong>
      {hasVerifiedData
        ? 'Showing the last verified projection while automatic retries continue.'
        : 'No verified projection has loaded. Automatic retries are continuing.'}
    </div>
  );
}
