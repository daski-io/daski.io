import { atomicUsdcPrice } from './displayFormat.ts';
import type { ListingPriceTerm, ListingStartingPrice } from './listing.ts';

// The one place that decides how a service's price reads. A service shows an
// amount when the skills that start a purchase all state one: a fixed amount,
// or a minimum the provider really sells at. Otherwise it shows the starting
// price its listing states, which the seller computes with its own quote code.
// Past purchases never set a price.

export interface PricedSkill {
  paymentRequired: boolean;
  /** What the skill costs, or null when it is quoted. */
  fixedAmountAtomic: string | null;
  /** The least a quoted skill costs, or null when the provider states none. */
  minimumAmountAtomic: string | null;
  /** Whether the skill starts a purchase; null when the gateway does not say. */
  startsPurchase: boolean | null;
}

export type ServicePrice =
  | { kind: 'fixed' | 'from'; amount: string }
  | { kind: 'quote' | 'free' };

const positive = (value: string | null): string | null =>
  value !== null && /^\d+$/.test(value) && BigInt(value) > 0n ? value : null;

export function skillPrice(skill: PricedSkill): ServicePrice {
  if (!skill.paymentRequired) return { kind: 'free' };
  const fixed = positive(skill.fixedAmountAtomic);
  if (fixed !== null) return { kind: 'fixed', amount: fixed };
  const minimum = positive(skill.minimumAmountAtomic);
  return minimum !== null ? { kind: 'from', amount: minimum } : { kind: 'quote' };
}

function signedPrice(skills: readonly PricedSkill[]): ServicePrice {
  const paid = skills.filter((skill) => skill.paymentRequired);
  if (paid.length === 0) return { kind: 'free' };
  // The marks count only when every paid skill has one: a missing mark is not a "no".
  const marked = paid.every((skill) => skill.startsPurchase !== null);
  const starting = marked ? paid.filter((skill) => skill.startsPurchase === true) : [];
  const prices = (starting.length > 0 ? starting : paid).map(skillPrice);
  const amounts: bigint[] = [];
  let everyFixed = true;
  for (const price of prices) {
    if (!('amount' in price)) return { kind: 'quote' };
    if (price.kind !== 'fixed') everyFixed = false;
    amounts.push(BigInt(price.amount));
  }
  const lowest = amounts.reduce((left, right) => left < right ? left : right);
  return everyFixed && amounts.every((amount) => amount === lowest)
    ? { kind: 'fixed', amount: lowest.toString() }
    : { kind: 'from', amount: lowest.toString() };
}

export function servicePrice(
  skills: readonly PricedSkill[],
  startingPrice: ListingStartingPrice | null = null,
): ServicePrice {
  const signed = signedPrice(skills);
  return signed.kind === 'quote' && startingPrice
    ? { kind: 'from', amount: startingPrice.amountAtomic }
    : signed;
}

export function priceLabel(price: ServicePrice): string {
  if (!('amount' in price)) return price.kind === 'free' ? 'Free' : 'By quote';
  const amount = `${atomicUsdcPrice(price.amount)} USDC`;
  return price.kind === 'from' ? `From ${amount}` : amount;
}

const termWords = (term: ListingPriceTerm) =>
  term.count === 1 ? term.unit : `${term.count} ${term.unit}s`;

/** What a card adds after an amount, such as " / year"; empty when the listing states no period. */
export function priceTermSuffix(price: ServicePrice, term: ListingPriceTerm | null): string {
  return term && 'amount' in price ? ` / ${termWords(term)}` : '';
}

/**
 * What a service page says under its price, such as "fixed, 1 year"; null when
 * it has nothing to add. One fixed price is the whole price. Behind a "From"
 * price there can be a quote, and a seller adds the tax it must collect to it.
 */
export function priceTermNote(price: ServicePrice, term: ListingPriceTerm | null): string | null {
  if (!('amount' in price)) return null;
  const period = term && `${term.count} ${term.unit}${term.count === 1 ? '' : 's'}`;
  const notes = price.kind === 'fixed' ? [period && `fixed, ${period}`] : [period, 'plus tax where it applies'];
  return notes.filter(Boolean).join(', ') || null;
}

/** What a list of services says once, under its "From" prices; null when it shows none. */
export const pricesTaxNote = (prices: readonly ServicePrice[]): string | null =>
  prices.some((price) => price.kind === 'from') ? '“From” prices are before tax, where it applies.' : null;
