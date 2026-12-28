import { companyInitials } from '../../lib/displayFormat';

/**
 * A company's logo, or its initials when it has none. The layout's script
 * swaps a logo that fails to load for the initials (src/lib/companyLogos.ts).
 */
export function CompanyLogo({ name, logoUrl, big = false }: {
  name: string;
  logoUrl: string | null;
  big?: boolean;
}) {
  return (
    <span className={`co-logo${logoUrl ? ' pic' : ''}${big ? ' big' : ''}`} aria-hidden="true">
      {logoUrl && <img src={logoUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
      <span className="co-initials">{companyInitials(name)}</span>
    </span>
  );
}

export function Company({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return (
    <span className="co">
      <CompanyLogo name={name} logoUrl={logoUrl} />
      <span>{name}</span>
    </span>
  );
}
