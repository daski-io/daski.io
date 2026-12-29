// The optional display information of a listing: who fulfills it, the period a
// price covers, the least a first purchase costs, and what a buyer should know
// first. None of it is part of a
// skill's signed contract. A gateway that does not publish it, or publishes a
// malformed part, leaves that part out; the service is always shown.

export interface ListingCompany {
  name: string;
  websiteUrl: string | null;
  logoUrl: string | null;
}

export type PriceTermUnit = 'day' | 'month' | 'year';

export interface ListingPriceTerm {
  unit: PriceTermUnit;
  count: number;
}

/** The least a first purchase costs now, as the seller computes it. The quote sets the price. */
export interface ListingStartingPrice {
  currency: 'USDC';
  amountAtomic: string;
}

export interface ListingBeforeYouBuy {
  asksFor: string[];
  goodToKnow: string[];
}

export interface ListingInfo {
  fulfilledBy: ListingCompany | null;
  priceTerm: ListingPriceTerm | null;
  startingPrice: ListingStartingPrice | null;
  beforeYouBuy: ListingBeforeYouBuy | null;
}

const MAX_POINTS = 12;

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function line(value: unknown, maximum: number): string | null {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const clean = value.trim();
  return clean.length > 0 && clean.length <= maximum ? clean : null;
}

/** An https address without credentials or fragment, or null. */
export function optionalHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2_048) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function company(value: unknown): ListingCompany | null {
  const item = object(value);
  const name = line(item?.name, 80);
  if (!item || !name) return null;
  return {
    name,
    websiteUrl: optionalHttpsUrl(item.websiteUrl),
    logoUrl: optionalHttpsUrl(item.logoUrl),
  };
}

function priceTerm(value: unknown): ListingPriceTerm | null {
  const item = object(value);
  if (!item || (item.unit !== 'day' && item.unit !== 'month' && item.unit !== 'year')) return null;
  const count = item.count ?? 1;
  return Number.isSafeInteger(count) && Number(count) >= 1 && Number(count) <= 120
    ? { unit: item.unit, count: Number(count) }
    : null;
}

function startingPrice(value: unknown): ListingStartingPrice | null {
  const item = object(value);
  const amount = item?.amountAtomic;
  return item?.currency === 'USDC' && typeof amount === 'string' && /^[1-9]\d{0,77}$/.test(amount)
    ? { currency: 'USDC', amountAtomic: amount }
    : null;
}

function points(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => line(item, 300))
    .filter((item): item is string => item !== null)
    .slice(0, MAX_POINTS);
}

function beforeYouBuy(value: unknown): ListingBeforeYouBuy | null {
  const item = object(value);
  if (!item) return null;
  const asksFor = points(item.asksFor);
  const goodToKnow = points(item.goodToKnow);
  return asksFor.length + goodToKnow.length > 0 ? { asksFor, goodToKnow } : null;
}

export function optionalListing(value: unknown): ListingInfo {
  const item = object(value);
  return {
    fulfilledBy: company(item?.fulfilledBy),
    priceTerm: priceTerm(item?.priceTerm),
    startingPrice: startingPrice(item?.startingPrice),
    beforeYouBuy: beforeYouBuy(item?.beforeYouBuy),
  };
}

/** The top-level input names of a skill, the required ones first. */
export interface SkillInputs {
  required: string[];
  optional: string[];
}

export function skillInputs(schema: unknown): SkillInputs {
  const item = object(schema);
  const names = Object.keys(object(item?.properties) ?? {}).filter((name) => name.length <= 96).slice(0, 64);
  const listed = Array.isArray(item?.required)
    ? item.required.filter((name): name is string => typeof name === 'string' && name.length > 0 && name.length <= 96)
    : [];
  const required = [...new Set(listed)].slice(0, 64);
  return { required, optional: names.filter((name) => !required.includes(name)) };
}
