import type { ReactNode } from 'react';
import { ServiceTile } from '../components/ServiceTile';
import { ServiceFacts } from '../components/service/ServiceFacts';
import { ServiceFolds } from '../components/service/ServiceFolds';
import { ServiceTrackRecord } from '../components/service/ServiceTrackRecord';
import type { ServiceDetail } from '../lib/api';
import type { ActivityRow } from '../lib/marketplacePresentation';

/** Static HTML. The page passes the command, the one part that needs scripts, as children. */
export function ServiceDetailPage({ service, purchases, explorerUrl, gatewayUrl, siteUrl, children }: {
  service: ServiceDetail;
  purchases: ActivityRow[] | null;
  explorerUrl: string;
  gatewayUrl: string | null;
  siteUrl: string;
  children?: ReactNode;
}) {
  // The full description stays on the page: it carries the seller's conditions.
  const paragraphs = service.serviceDescription.split(/\n+/).filter((line) => line.trim() !== '');
  return (
    <div className="wrap">
      <a className="back" href="/">← All services</a>
      <div className="svcp">
        <div className="svcp-title">
          <ServiceTile categoryFamily={service.categoryFamily} size={24} />
          <h1>{service.name}</h1>
        </div>
        {paragraphs.map((paragraph, index) => <p key={index} className="svcp-lead">{paragraph}</p>)}
        <ServiceFacts service={service} prompt={children} />
        <ServiceTrackRecord service={service} purchases={purchases} explorerUrl={explorerUrl} />
        <ServiceFolds service={service} siteUrl={siteUrl} gatewayUrl={gatewayUrl} />
      </div>
    </div>
  );
}
