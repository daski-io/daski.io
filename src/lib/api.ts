import { parseRailMetadata } from './railMetadata.ts';
import { atomicUsdc, reputationRate } from './displayFormat.ts';
import { recoveredAsCompleted } from './recoveredAsCompleted.ts';
import { assertGatewayChain } from './chains.ts';
import { optionalFileInputs, type FreeSkillFileInput } from './fileInputs.ts';

export { atomicUsdc, formatDuration, reputationRate } from './displayFormat.ts';

// Where a request goes. The public origin is what the browser also uses; the
// optional internal origin is server-only and points at Railway private
// networking (for example http://gateway.railway.internal:8080). When the
// internal origin fails, the request falls back to the public origin, unless
// it timed out (see internalFailure), and the internal one is skipped for a
// minute. `chainId` is the chain this instance
// is configured for: rail metadata reporting another chain is refused.
export interface GatewayTarget {
  url: string;
  internalUrl?: string | null;
  chainId?: number;
}

const INTERNAL_RETRY_MS = 60_000;
const internalDisabledUntil = new Map<string, number>();

function internalOrigin(target: GatewayTarget): string | null {
  if (!import.meta.env?.SSR) return null;
  const value = target.internalUrl?.trim().replace(/\/+$/, '');
  return value && value !== target.url ? value : null;
}

export interface StandardOutcome {
  providerAgentId: string;
  serviceId: string;
  outcomeId: string;
  skillId: string;
  service: StandardServicePresentation;
  skill: StandardSkillPresentation;
  providerReputation: StandardReputation;
  serviceReputation: StandardReputation;
}

export interface StandardServicePresentation {
  id: string;
  name: string;
}

export interface StandardSkillPresentation {
  id: string;
  name: string;
}

export interface StandardReputation {
  transactionCount: string;
  completedCount: string;
  failedCount: string;
  canceledCount: string;
  completionSampleSize: string;
  completionRate: number | null;
  confirmedCount: string;
  notConfirmedCount: string;
  confirmationSampleSize: string;
  buyerSatisfactionRate: number | null;
  valueWeightedBuyerSatisfactionRate: number | null;
  totalPaid: string;
  totalRefunded: string;
  averageFulfillmentSeconds: number | null;
  fulfillmentSampleSize: string;
  recentPurchases: PublicMarketplacePurchase[];
  safeBlock: string | null;
}

export interface PublicMarketplacePurchase {
  serviceName?: string;
  skillName?: string;
  orderKey: string;
  txHash: string | null;
  payer: string;
  buyerAgentId: string | null;
  buyerName: string | null;
  amount: string;
  outcomeId: string;
  timestamp: string;
}

export interface PublicServiceLegal {
  marketplaceTermsUrl: string;
  marketplacePrivacyUrl: string;
  providerLegalName: string;
  providerTermsUrl: string;
  providerPrivacyUrl: string;
}

export interface PublicSkill {
  id: string;
  skillId: string;
  name: string;
  description: string;
  tags: string[];
  documentationUrl: string;
  basePrice: string | null;
  fixedAmountAtomic: string | null;
  variable: boolean;
  paymentRequired: boolean;
  acceptingNewOrders: boolean;
  fulfillmentMode: 'automated' | 'human' | 'hybrid';
  assetType: string | null;
  splitterAddress: string | null;
}

// Something an asset's owner can do with what it bought: an action of the
// provider's signed asset-action catalog, not a listing. Free; the buyer's
// wallet authorizes it through the gateway.
export interface PublicOwnerAction {
  actionId: string;
  name: string;
  description: string | null;
  documentationUrl: string | null;
  assetType: string;
  destructive: boolean;
}

// A free skill the provider serves on its own A2A endpoint. `fileInputs`
// names the input fields that also take the file itself (empty when none, or
// when the gateway's declaration is malformed).
export interface PublicFreeSkill {
  skillId: string;
  name: string;
  description: string;
  documentationUrl: string | null;
  fileInputs: FreeSkillFileInput[];
}

export interface PublicService {
  gatewayRegistrationId: string;
  providerAgentId: string;
  serviceId: string;
  name: string;
  providerAddress: string;
  agentCardUrl: string;
  categoryFamily: string;
  serviceType: string;
  jurisdictions: string[];
  serviceDescription: string;
  serviceLifecycle: string;
  turnaroundEstimate: string;
  providerA2AUrl: string;
  /**
   * The provider's own website, from its ERC-8004 registration file's
   * `external_url` as the gateway reads it; null when it names none. The
   * pages link to this field alone for a website, never to the provider's
   * A2A origin (its API).
   */
  providerWebsiteUrl: string | null;
  providerName: string;
  serviceSlug: string;
  serviceVersion: string;
  acceptingNewOrders: boolean;
  legal: PublicServiceLegal;
  pricing: {
    currency: string;
    basePrice: string | null;
    variable: boolean;
  };
  skills: PublicSkill[];
  ownerActions: PublicOwnerAction[];
  freeSkills: PublicFreeSkill[];
  freshness: {
    lastValidatedAt: string | null;
    presentationStaleAfterSeconds: number;
    commerceFreshnessSeconds: number;
  };
  providerReputation: ReputationStats | null;
  serviceReputation: ReputationStats | null;
}

// On-chain reputation aggregates at a safe block. Nullable on the wire: the
// gateway degrades them to null on read failure, and the list endpoint omits
// them entirely.
export interface ReputationStats {
  completed: string;
  failed: string;
  canceled: string;
  confirmed: string;
  notConfirmed: string;
  transactions: string;
  refundedAmount: string | null;
  safeBlock: string;
}

export function reputationRates(stats: ReputationStats): {
  purchases: number;
  completionRate: number | null;
  buyerSatisfaction: number | null;
} {
  const completed = Number(stats.completed);
  const terminal = completed + Number(stats.failed) + Number(stats.canceled);
  const confirmed = Number(stats.confirmed);
  const confirmations = confirmed + Number(stats.notConfirmed);
  return {
    purchases: Number(stats.transactions),
    completionRate: terminal > 0 ? (completed / terminal) * 100 : null,
    buyerSatisfaction: confirmations > 0 ? (confirmed / confirmations) * 100 : null,
  };
}

export interface ReputationTile {
  label: string;
  value: string;
}

export function reputationTiles(stats: ReputationStats): ReputationTile[] {
  const rates = reputationRates(stats);
  return [
    { label: 'Purchases', value: String(rates.purchases) },
    { label: 'Completed', value: stats.completed },
    { label: 'Completion rate', value: reputationRate(rates.completionRate) },
    { label: 'Buyer satisfaction', value: reputationRate(rates.buyerSatisfaction) },
    ...(stats.refundedAmount !== null
      ? [{ label: 'Refunded', value: `${atomicUsdc(stats.refundedAmount)} USDC` }]
      : []),
  ];
}

export type ServiceDetail = PublicService;

export interface ProviderDetail {
  providerAgentId: string;
  providerName: string;
  providerAddress: string;
  providerA2AUrl: string;
  /** The provider's website, from the first of its services that names one. */
  providerWebsiteUrl: string | null;
  agentCardUrl: string;
  legal: PublicServiceLegal;
  services: PublicService[];
}

export interface StandardRailMetadata {
  version: 2 | 3;
  outcomeSchemaVersion: 1 | null;
  chainId: number;
  network: string;
  paymentRail: {
    scheme: string;
    network: string;
    asset: string;
    transferMethod: string;
    activeRailProfileHash: string;
    activeRailProfileUrl: string;
  };
  contracts: {
    identityRegistry: string;
    agentIndex: string;
    providerRegistry: string;
    serviceRegistry: string;
    validationRegistry: string;
    reputationStorage: string;
    eas: string;
    usdc: string;
  };
  outcomes: StandardOutcome[];
}

type JsonRecord = Record<string, unknown>;

function record(value: unknown, label: string): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`gateway ${label} is not an object`);
  }
  return value as JsonRecord;
}

function text(
  value: unknown,
  label: string,
  maximum = 32_000,
): string {
  if (
    typeof value !== 'string' || value.length === 0 || value.length > maximum ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) throw new Error(`gateway ${label} is invalid`);
  return value;
}

function multilineText(
  value: unknown,
  label: string,
  maximum = 32_000,
): string {
  if (
    typeof value !== 'string' || value.length === 0 || value.length > maximum ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
  ) throw new Error(`gateway ${label} is invalid`);
  return value;
}

function decimal(value: unknown, label: string): string {
  const found = text(value, label, 80);
  if (!/^\d+$/.test(found)) throw new Error(`gateway ${label} is invalid`);
  return found;
}

function hex(value: unknown, label: string, bytes: number): string {
  const found = text(value, label, 2 + bytes * 2);
  if (!new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`).test(found)) {
    throw new Error(`gateway ${label} is invalid`);
  }
  return found.toLowerCase();
}

function booleanValue(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`gateway ${label} is invalid`);
  return value;
}

function integer(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new Error(`gateway ${label} is invalid`);
  }
  return Number(value);
}

function strings(value: unknown, label: string, maximum = 128): string[] {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new Error(`gateway ${label} is invalid`);
  }
  return value.map((item, index) => text(item, `${label}[${index}]`, 512));
}

function httpsUrl(value: unknown, label: string): string {
  const parsed = new URL(text(value, label, 2_048));
  if (
    parsed.protocol !== 'https:' || parsed.username || parsed.password ||
    parsed.hash
  ) throw new Error(`gateway ${label} is invalid`);
  return parsed.toString();
}

/**
 * An optional website: an https address without credentials or fragment, or
 * null. A malformed one is shown as none rather than hiding the service.
 */
function optionalWebsite(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  try {
    return httpsUrl(value, 'provider website');
  } catch {
    return null;
  }
}

function nullableTimestamp(value: unknown, label: string): string | null {
  if (value === null) return null;
  const found = text(value, label, 64);
  if (!Number.isFinite(Date.parse(found))) throw new Error(`gateway ${label} is invalid`);
  return found;
}

function parseLegal(value: unknown): PublicServiceLegal {
  const legal = record(value, 'service legal metadata');
  return {
    marketplaceTermsUrl: httpsUrl(legal.marketplaceTermsUrl, 'marketplace terms URL'),
    marketplacePrivacyUrl: httpsUrl(legal.marketplacePrivacyUrl, 'marketplace privacy URL'),
    providerLegalName: text(legal.providerLegalName, 'provider legal name', 512),
    providerTermsUrl: httpsUrl(legal.providerTermsUrl, 'provider terms URL'),
    providerPrivacyUrl: httpsUrl(legal.providerPrivacyUrl, 'provider privacy URL'),
  };
}

function fixedUsdcAmount(pricingValue: unknown): string | null {
  const pricing = record(pricingValue, 'skill pricing');
  const usdc = record(pricing.USDC, 'USDC pricing');
  const amount = usdc.fixed_amount;
  return typeof amount === 'string' && /^\d+$/.test(amount) ? amount : null;
}

function parsePublicSkill(value: unknown): PublicSkill {
  const skill = record(value, 'skill');
  const presentation = record(skill.presentation, 'skill presentation');
  const contract = record(skill.contract, 'skill contract');
  const listing = record(skill.listing, 'skill listing');
  const paymentRequired = booleanValue(
    contract.paymentRequired,
    'skill paymentRequired',
  );
  const fixedAmountAtomic = fixedUsdcAmount(contract.pricing);
  const fulfillmentMode = text(
    contract.fulfillmentMode,
    'skill fulfillment mode',
    16,
  );
  if (!['automated', 'human', 'hybrid'].includes(fulfillmentMode)) {
    throw new Error('gateway skill fulfillment mode is invalid');
  }
  const assetType = contract.assetType === null
    ? null
    : text(contract.assetType, 'skill asset type', 128);
  return {
    id: text(listing.listingId, 'listing ID', 64),
    skillId: text(skill.skillId, 'skill ID', 96),
    name: text(presentation.name, 'skill name', 160),
    description: multilineText(presentation.description, 'skill description'),
    tags: strings(presentation.tags, 'skill tags', 64),
    documentationUrl: httpsUrl(
      presentation.documentationUrl,
      'skill documentation URL',
    ),
    basePrice: fixedAmountAtomic === null ? null : atomicUsdc(fixedAmountAtomic),
    fixedAmountAtomic,
    variable: paymentRequired && fixedAmountAtomic === null,
    paymentRequired,
    acceptingNewOrders: booleanValue(
      skill.acceptingNewOrders,
      'skill acceptingNewOrders',
    ),
    fulfillmentMode: fulfillmentMode as PublicSkill['fulfillmentMode'],
    assetType,
    splitterAddress: listing.splitterAddress === null
      ? null
      : hex(listing.splitterAddress, 'splitter address', 20),
  };
}

// Display enrichments a gateway release added: absent from older gateways,
// and a malformed entry is left out instead of failing the whole service.
function optionalEntries<T>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) return [];
  const parsed: T[] = [];
  for (const item of value.slice(0, 128)) {
    try {
      parsed.push(parse(item));
    } catch {
      // Left out.
    }
  }
  return parsed;
}

function nullableHttpsUrl(value: unknown, label: string): string | null {
  return value === null || value === undefined ? null : httpsUrl(value, label);
}

function parseOwnerAction(value: unknown): PublicOwnerAction {
  const item = record(value, 'owner action');
  if (item.paymentRequired !== false) throw new Error('gateway owner action is not free');
  return {
    actionId: text(item.actionId, 'owner action ID', 96),
    name: text(item.name, 'owner action name', 160),
    description: item.description === null || item.description === undefined
      ? null
      : multilineText(item.description, 'owner action description'),
    documentationUrl: nullableHttpsUrl(item.documentationUrl, 'owner action documentation URL'),
    assetType: text(item.assetType, 'owner action asset type', 128),
    destructive: booleanValue(item.destructive, 'owner action destructive'),
  };
}

function parseFreeSkill(value: unknown, agentCardUrl: string): PublicFreeSkill {
  const item = record(value, 'free skill');
  return {
    skillId: text(item.skillId, 'free skill ID', 96),
    name: text(item.name, 'free skill name', 160),
    description: multilineText(item.description, 'free skill description'),
    documentationUrl: nullableHttpsUrl(item.documentationUrl, 'free skill documentation URL'),
    fileInputs: optionalFileInputs(item.fileInputs, agentCardUrl),
  };
}

function parseReputationStats(value: unknown, label: string): ReputationStats {
  const item = record(value, label);
  // A failed order the provider later recovered counts as completed.
  const counted = recoveredAsCompleted(
    decimal(item.completed, `${label} completed`),
    decimal(item.failed, `${label} failed`),
    item.recovered === undefined || item.recovered === null
      ? null
      : decimal(item.recovered, `${label} recovered`),
  );
  return {
    completed: counted.completed,
    failed: counted.failed,
    canceled: decimal(item.canceled, `${label} canceled`),
    confirmed: decimal(item.confirmed, `${label} confirmed`),
    notConfirmed: decimal(item.notConfirmed, `${label} not confirmed`),
    transactions: decimal(item.transactions, `${label} transactions`),
    refundedAmount: item.refundedAmount === undefined || item.refundedAmount === null
      ? null
      : decimal(item.refundedAmount, `${label} refunded amount`),
    safeBlock: decimal(item.safeBlock, `${label} safe block`),
  };
}

function parsePublicService(value: unknown): PublicService {
  const item = record(value, 'service');
  const service = record(item.service, 'service contract');
  const rail = record(item.standardRail, 'standard rail');
  const freshness = record(item.freshness, 'service freshness');
  if (!Array.isArray(item.skills) || item.skills.length === 0 || item.skills.length > 128) {
    throw new Error('gateway service skills are invalid');
  }
  const skills = item.skills.map(parsePublicSkill);
  const paid = skills.filter((skill) => skill.paymentRequired);
  const fixed = paid
    .map((skill) => skill.fixedAmountAtomic)
    .filter((amount): amount is string => amount !== null)
    .map(BigInt);
  const minimum = fixed.length === paid.length && fixed.length > 0
    ? fixed.reduce((left, right) => left < right ? left : right)
    : null;
  const legal = parseLegal(item.legal);
  return {
    gatewayRegistrationId: text(
      item.gatewayRegistrationId,
      'gateway registration ID',
      64,
    ),
    providerAgentId: decimal(item.providerAgentId, 'provider agent ID'),
    serviceId: hex(item.serviceId, 'service ID', 32),
    name: text(item.name, 'service name', 160),
    providerAddress: hex(item.providerPayee, 'provider payee', 20),
    agentCardUrl: httpsUrl(item.agentCardUrl, 'Agent Card URL'),
    categoryFamily: text(service.categoryFamily, 'category family', 128),
    serviceType: text(service.serviceType, 'service type', 128),
    jurisdictions: strings(service.jurisdictions, 'service jurisdictions', 64),
    serviceDescription: multilineText(item.description, 'service description'),
    serviceLifecycle: text(service.lifecycle, 'service lifecycle', 128),
    turnaroundEstimate: text(
      service.turnaroundEstimate,
      'turnaround estimate',
      512,
    ),
    providerA2AUrl: httpsUrl(rail.origin, 'provider origin'),
    providerWebsiteUrl: optionalWebsite(item.providerWebsiteUrl),
    providerName: legal.providerLegalName,
    serviceSlug: text(service.slug, 'service slug', 64),
    serviceVersion: text(service.version, 'service version', 32),
    acceptingNewOrders: booleanValue(
      service.acceptingNewOrders,
      'service acceptingNewOrders',
    ),
    legal,
    pricing: {
      currency: 'USDC',
      basePrice: paid.length === 0
        ? '0'
        : minimum === null ? null : atomicUsdc(minimum.toString()),
      variable: paid.some((skill) => skill.variable),
    },
    skills,
    ownerActions: optionalEntries(item.ownerActions, parseOwnerAction),
    // The service is refused above when its Agent Card URL is not credential-free HTTPS.
    freeSkills: optionalEntries(item.freeSkills, (entry) => parseFreeSkill(entry, String(item.agentCardUrl))),
    freshness: {
      lastValidatedAt: nullableTimestamp(
        freshness.lastValidatedAt,
        'last validated timestamp',
      ),
      presentationStaleAfterSeconds: integer(
        freshness.presentationStaleAfterSeconds,
        'presentation stale interval',
      ),
      commerceFreshnessSeconds: integer(
        freshness.commerceFreshnessSeconds,
        'commerce freshness interval',
      ),
    },
    providerReputation: item.providerReputation === undefined || item.providerReputation === null
      ? null
      : parseReputationStats(item.providerReputation, 'provider reputation'),
    serviceReputation: item.serviceReputation === undefined || item.serviceReputation === null
      ? null
      : parseReputationStats(item.serviceReputation, 'service reputation'),
  };
}

const FETCH_TIMEOUT_MS = 10_000;

export class GatewayHttpError extends Error {
  status: number;

  constructor(status: number, path: string) {
    super(`gateway ${path} → ${status}`);
    this.status = status;
  }
}

async function fetchJsonFrom<T>(
  origin: string,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${origin}${path}`, {
    signal: signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new GatewayHttpError(response.status, path);
  return response.json() as Promise<T>;
}

/**
 * What a failed request to the internal origin means.
 *
 * - `final`: the gateway answered (a 4xx) or the caller gave up. The error
 *   stands and the internal origin stays in use.
 * - `timeout`: the gateway was slow or the private path stalled. The request
 *   is not replayed against the public origin, which reaches the same
 *   gateway: on 2026-10-10 three timed-out detail refreshes replayed there
 *   and queued behind their own first copies, doubling the gateway's work.
 *   Later requests skip the internal origin for a minute.
 * - `retry`: anything else, such as a refused connection or a 5xx. The
 *   request goes to the public origin at once, and later requests skip the
 *   internal origin for a minute.
 */
export function internalFailure(
  error: unknown,
  signal?: AbortSignal,
): 'final' | 'timeout' | 'retry' {
  if (error instanceof GatewayHttpError) return error.status < 500 ? 'final' : 'retry';
  if (signal?.aborted) return 'final';
  return (error as { name?: unknown } | null)?.name === 'TimeoutError' ? 'timeout' : 'retry';
}

async function fetchJson<T>(
  target: GatewayTarget,
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const internal = internalOrigin(target);
  if (internal && Date.now() >= (internalDisabledUntil.get(internal) ?? 0)) {
    try {
      return await fetchJsonFrom<T>(internal, path, signal);
    } catch (error) {
      const failure = internalFailure(error, signal);
      if (failure === 'final') throw error;
      internalDisabledUntil.set(internal, Date.now() + INTERNAL_RETRY_MS);
      if (failure === 'timeout') {
        console.error(
          `gateway internal origin ${internal} timed out; later requests use ${target.url}`,
          error,
        );
        throw error;
      }
      console.error(
        `gateway internal origin ${internal} failed; using ${target.url}`,
        error,
      );
    }
  }
  return fetchJsonFrom<T>(target.url, path, signal);
}

// Server-side stale-while-revalidate cache of parsed gateway payloads.
//
// Pages render from the last good payload immediately. A payload older than
// CACHE_FRESH_MS is refreshed in the background, one refresh per key at a
// time, so only the first request after process start waits on the gateway.
// The browser bypasses the cache so client-side polling stays live.
export interface Snapshot<T> {
  value: T;
  fetchedAt: number;
}

const CACHE_FRESH_MS = 30_000;
const cache = new Map<string, Snapshot<unknown>>();
const refreshing = new Map<string, Promise<Snapshot<unknown>>>();

function refresh<T>(key: string, load: () => Promise<T>): Promise<Snapshot<T>> {
  const pending = refreshing.get(key) as Promise<Snapshot<T>> | undefined;
  if (pending) return pending;
  const next = load()
    .then((value) => {
      const snapshot = { value, fetchedAt: Date.now() };
      cache.set(key, snapshot);
      return snapshot;
    })
    .finally(() => refreshing.delete(key));
  refreshing.set(key, next);
  return next;
}

async function cachedSnapshot<T>(
  key: string,
  load: () => Promise<T>,
): Promise<Snapshot<T>> {
  if (!import.meta.env?.SSR) {
    return { value: await load(), fetchedAt: Date.now() };
  }
  const entry = cache.get(key) as Snapshot<T> | undefined;
  if (!entry) return refresh(key, load);
  if (Date.now() - entry.fetchedAt >= CACHE_FRESH_MS) {
    refresh(key, load).catch((error) => {
      console.error(`gateway refresh failed for ${key}`, error);
    });
  }
  return entry;
}

export function parseServiceIndex(value: unknown): { services: PublicService[] } {
  const response = record(value, 'service index');
  if (!Array.isArray(response.services) || response.services.length > 100) {
    throw new Error('gateway service index is invalid');
  }
  const services = response.services.map(parsePublicService);
  if (new Set(services.map((service) => service.serviceId)).size !== services.length) {
    throw new Error('gateway service index contains duplicate service IDs');
  }
  return { services };
}

const SERVICES_PATH = '/public/v3/services?limit=100';
const RAIL_METADATA_PATH = '/.well-known/daski-chain.json';

// Snapshots are keyed by gateway origin so two networks never share an entry.
function cacheKey(target: GatewayTarget, path: string): string {
  return `${target.url} ${path}`;
}

export async function getServices(target: GatewayTarget, signal?: AbortSignal) {
  const { value: response } = await cachedSnapshot(cacheKey(target, SERVICES_PATH), async () =>
    parseServiceIndex(await fetchJson<unknown>(target, SERVICES_PATH, signal)));
  return {
    services: response.services,
    cachedAt: response.services
      .map((service) => service.freshness.lastValidatedAt)
      .filter((value): value is string => value !== null)
      .sort()
      .at(0) ?? null,
  };
}

export async function getServiceDetail(
  target: GatewayTarget,
  serviceId: string,
  signal?: AbortSignal,
): Promise<ServiceDetail> {
  const normalized = hex(serviceId, 'service ID', 32);
  const path = `/public/v3/services/${encodeURIComponent(normalized)}`;
  const { value } = await cachedSnapshot(cacheKey(target, path), async () =>
    parsePublicService(await fetchJson<unknown>(target, path, signal)));
  return value;
}

export function providerDetailFromServices(
  services: PublicService[],
  providerAgentId: string,
): ProviderDetail | null {
  const normalized = decimal(providerAgentId, 'provider agent ID');
  const owned = services.filter((service) => service.providerAgentId === normalized);
  const first = owned[0];
  if (!first) return null;
  return {
    providerAgentId: normalized,
    providerName: first.providerName,
    providerAddress: first.providerAddress,
    providerA2AUrl: first.providerA2AUrl,
    providerWebsiteUrl: owned.find((service) => service.providerWebsiteUrl !== null)?.providerWebsiteUrl ?? null,
    agentCardUrl: first.agentCardUrl,
    legal: first.legal,
    services: owned,
  };
}

export async function getProviderDetail(
  target: GatewayTarget,
  providerAgentId: string,
  signal?: AbortSignal,
): Promise<ProviderDetail | null> {
  const { services } = await getServices(target, signal);
  return providerDetailFromServices(services, providerAgentId);
}

export async function getRailMetadataSnapshot(
  target: GatewayTarget,
  signal?: AbortSignal,
): Promise<Snapshot<StandardRailMetadata>> {
  return cachedSnapshot(cacheKey(target, RAIL_METADATA_PATH), async () => {
    const metadata = parseRailMetadata(
      await fetchJson<unknown>(target, RAIL_METADATA_PATH, signal),
    );
    // A gateway serving another chain is refused before anything is cached.
    if (target.chainId !== undefined) assertGatewayChain(metadata.chainId, target.chainId);
    return metadata;
  });
}

export async function getRailMetadata(target: GatewayTarget, signal?: AbortSignal) {
  return (await getRailMetadataSnapshot(target, signal)).value;
}

export function serviceKey(service: Pick<PublicService, 'serviceId'>): string {
  return service.serviceId;
}

export function servicePath(service: Pick<PublicService, 'serviceId'>): string {
  return `/service/${encodeURIComponent(service.serviceId)}`;
}

export function providerPath(
  provider: Pick<PublicService, 'providerAgentId'>,
): string {
  return `/provider/${encodeURIComponent(provider.providerAgentId)}`;
}

// The fields a catalog card renders. The home page passes these to its island
// instead of full services so skill descriptions and legal metadata stay out
// of the hydration payload.
export type ServiceCardData = Pick<
  PublicService,
  | 'serviceId' | 'name' | 'categoryFamily' | 'serviceType'
  | 'turnaroundEstimate' | 'providerName' | 'pricing'
> & { skills: Pick<PublicSkill, 'skillId' | 'paymentRequired'>[] };

export function serviceCardData(service: PublicService): ServiceCardData {
  return {
    serviceId: service.serviceId,
    name: service.name,
    categoryFamily: service.categoryFamily,
    serviceType: service.serviceType,
    turnaroundEstimate: service.turnaroundEstimate,
    providerName: service.providerName,
    pricing: service.pricing,
    skills: service.skills.map(({ skillId, paymentRequired }) => ({
      skillId,
      paymentRequired,
    })),
  };
}

type PricedService = Pick<PublicService, 'pricing'> & {
  skills: Pick<PublicSkill, 'paymentRequired'>[];
};

export function priceDisplay(service: PricedService) {
  const paid = service.skills.filter((skill) => skill.paymentRequired);
  if (paid.length === 0) return { value: 'free', unit: null };
  return service.pricing.basePrice !== null && !service.pricing.variable
    ? { value: service.pricing.basePrice, unit: 'USDC' }
    : { value: 'variable', unit: 'USDC' };
}

export function priceRange(service: PricedService): string {
  const price = priceDisplay(service);
  return price.unit ? `${price.value} ${price.unit}` : price.value;
}

export function serviceChips(
  service: { skills: Pick<PublicSkill, 'skillId'>[] },
): string[] {
  return service.skills.slice(0, 4).map((skill) => skill.skillId);
}

export function buyerDisplay(purchase: PublicMarketplacePurchase): string {
  const name = purchase.buyerName?.trim();
  if (name) return name;
  if (purchase.buyerAgentId) return `agent#${purchase.buyerAgentId}`;
  return shortAddress(purchase.payer, 8, 6);
}

export function shortAddress(value: string, head = 8, tail = 6): string {
  return value.length > head + tail ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}
