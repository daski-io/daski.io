import { useMemo, useState } from 'react';
import { ServiceTile } from '../ServiceTile';
import { Company } from '../ui/Company';
import { serviceKey, servicePath, type ServiceCardData } from '../../lib/api';
import { companyName, turnaroundLabel } from '../../lib/displayFormat';
import { priceLabel, pricesTaxNote, priceTermSuffix } from '../../lib/price';
import {
  filterServicesByCategory,
  populatedCategoryFamilies,
  type CategoryFamilyFilter,
} from '../../config/service-taxonomy';

interface ServicesDirectoryProps {
  services: ServiceCardData[];
  /** False while this network has no gateway: the directory shows its empty state and never fetches. */
  configured: boolean;
  error?: string | null;
}

export function ServicesDirectory({ services, configured, error }: ServicesDirectoryProps) {
  const [filter, setFilter] = useState<CategoryFamilyFilter>('all');
  const filters = useMemo(
    () => [
      { slug: 'all' as const, label: 'All', count: services.length },
      ...populatedCategoryFamilies(services),
    ],
    [services],
  );
  const filtered = useMemo(() => filterServicesByCategory(services, filter), [services, filter]);
  const taxNote = pricesTaxNote(filtered.map((service) => service.price));

  return (
    <section id="directory" aria-labelledby="services-title">
      <h2 className="vh" id="services-title">Services</h2>
      {services.length > 0 && (
        <div className="filters" role="group" aria-label="Filter by category">
          {filters.map((category) => (
            <button
              key={category.slug}
              className="filter"
              type="button"
              aria-pressed={filter === category.slug}
              onClick={() => setFilter(category.slug)}
            >
              {category.label} <span>{category.count}</span>
            </button>
          ))}
        </div>
      )}
      {error ? (
        <div className="card empty">Couldn&apos;t load services from the gateway: {error}</div>
      ) : !configured || services.length === 0 ? (
        <div className="card empty">No services listed yet.</div>
      ) : (
        <>
          <div className="grid">
            {/* The gateway-issued canonical service id is the catalog identity. */}
            {filtered.map((service) => <ServiceCard key={serviceKey(service)} service={service} />)}
          </div>
          {taxNote && <p className="tax-note">{taxNote}</p>}
        </>
      )}
    </section>
  );
}

function ServiceCard({ service }: { service: ServiceCardData }) {
  const per = priceTermSuffix(service.price, service.priceTerm);
  return (
    <a className="card svc" href={servicePath(service)}>
      <div className="svc-row">
        <ServiceTile categoryFamily={service.categoryFamily} />
        <h3>{service.name}</h3>
      </div>
      <p className="svc-desc">{service.description}</p>
      <dl className="who">
        <div className="price">
          <dt>Price</dt>
          <dd><span>{priceLabel(service.price)}</span>{per && <span className="per">{per}</span>}</dd>
        </div>
        <div><dt>Turnaround</dt><dd>{turnaroundLabel(service.turnaroundEstimate)}</dd></div>
        <div>
          <dt>Sold by</dt>
          <dd><Company name={companyName(service.providerName)} logoUrl={service.providerLogoUrl} /></dd>
        </div>
        {service.fulfilledBy && (
          <div>
            <dt>Fulfilled by</dt>
            <dd><Company name={service.fulfilledBy.name} logoUrl={service.fulfilledBy.logoUrl} /></dd>
          </div>
        )}
      </dl>
    </a>
  );
}
