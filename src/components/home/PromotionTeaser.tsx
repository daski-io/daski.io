import { promotionTeaserText } from '../../lib/promotionPresentation';
import { promotionPath, type PromotionView } from '../../lib/promotionView';

/**
 * One linked strip under the home page hero for the open promotion. Static
 * HTML: the home page renders it only when the server has an open promotion
 * to advertise.
 */
export function PromotionTeaser({ promotion }: { promotion: PromotionView }) {
  return (
    <a href={promotionPath(promotion)} className="promo">
      <strong>{promotion.name}</strong>
      <span>{promotionTeaserText(promotion)}</span>
      <span>See promotion →</span>
    </a>
  );
}
