import { Icon } from './ui/Icon';
import { categoryFamilyConfig } from '../config/service-taxonomy';

/** The category's icon in its color, standing for a service. */
export function ServiceTile({ categoryFamily, size = 20 }: { categoryFamily: string; size?: number }) {
  const family = categoryFamilyConfig(categoryFamily);
  return (
    <div className="svc-tile" style={{ color: family.color }} aria-hidden="true">
      <Icon name={family.icon} size={size} />
    </div>
  );
}
