import type { ReactNode } from 'react';
import { providerPath, type ServiceDetail } from '../../lib/api';
import { companyName, turnaroundLabel } from '../../lib/displayFormat';
import { priceLabel, priceTermNote } from '../../lib/price';
import { Company } from '../ui/Company';

/** The card a buyer acts on: price, time, who sells and fulfills, and the command. */
export function ServiceFacts({ service, prompt }: { service: ServiceDetail; prompt: ReactNode }) {
  const { fulfilledBy, priceTerm } = service.listing;
  const note = priceTermNote(service.price, priceTerm);
  const paid = service.skills.filter((skill) => skill.paymentRequired);
  const paused = paid.length > 0 && paid.every((skill) => !skill.acceptingNewOrders);
  return (
    <section className="card buy" aria-label={`Buy ${service.name}`}>
      <dl className={fulfilledBy ? 'facts' : 'facts facts-3'}>
        <div className="price">
          <dt>Price</dt>
          <dd>{priceLabel(service.price)}{note && <small>{note}</small>}</dd>
        </div>
        <div><dt>Turnaround</dt><dd>{turnaroundLabel(service.turnaroundEstimate)}</dd></div>
        <div>
          <dt>Sold by</dt>
          <dd>
            <a href={providerPath(service)}>
              <Company name={companyName(service.providerName)} logoUrl={service.providerLogoUrl} />
            </a>
          </dd>
        </div>
        {fulfilledBy && (
          <div>
            <dt>Fulfilled by</dt>
            <dd>
              {fulfilledBy.websiteUrl
                ? <a href={fulfilledBy.websiteUrl} target="_blank" rel="noreferrer nofollow"><Company {...fulfilledBy} /></a>
                : <Company {...fulfilledBy} />}
            </dd>
          </div>
        )}
      </dl>
      <div className="buy-in">
        {paused && (
          <p className="card notice"><strong>Not taking new orders right now.</strong>The seller has paused this service.</p>
        )}
        {prompt}
        <div className="buy-end">
          <a className="link" href="/agents">How to buy →</a>
          <a className="link" href="#for-agents">For AI agents →</a>
        </div>
      </div>
    </section>
  );
}
