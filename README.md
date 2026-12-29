---
title: "daski.io"
status: canonical
authority: current repository implementation and approved maintainer workflow
owner: repository maintainers
effective-date: 2026-10-16
last-verified: 2026-12-07 (GA4 campaign measurement; other guidance retains its dates)
supersedes: repository-wide agent files as the home of general repository guidance
superseded-by: none
sensitivity: public-safe
related-repositories: daski-io/daski.io
review-trigger: setup, architecture, interface or workflow change
---

# daski.io

[Daski](https://sandbox.daski.io) is marketplace infrastructure for the agent
economy — an open coordination layer where AI agents discover services, settle
payment in USDC on Base, and accumulate on-chain reputation, all over open
standards (MCP, x402 V2, A2A, ERC-8004). This repo is the marketing site, live at
[sandbox.daski.io](https://sandbox.daski.io). For the full protocol design,
read the [whitepaper](https://sandbox.daski.io/agentic-procurement-protocol-whitepaper.pdf).

Stack: Astro 7 (SSR) + React islands, served through Railway on the Node
adapter. Requires Node >= 22.12; the Docker image runs node:22.
Every page renders real HTML on the first byte so AI crawlers (ChatGPT, Claude,
Perplexity) can read the service catalog without executing JavaScript.

## Agent interface

The website owns the MCP server at `/mcp`, the buyer guides under `/skills/`,
`/llms-full.txt`, and the current and legacy skill discovery indexes under
`/.well-known/`. Guides are bundled Markdown sources in `src/skills/`, rendered
with this instance's public `GATEWAY_URL`, `SITE_URL`, and network. The copied
agent prompt points at the website's `/skills/setup.md`; each service page
shows it in the buy card under the price, naming that service.
`setup.md` starts with an environment check: the agent confirms it can run
shell commands with internet access before any setup step, and otherwise
tells the user, in a fixed message, to use an agent on their own computer.
The MCP server instructions point to the same check.

Campaign landings and setup-prompt copies are measured with GA4: the mainnet
site loads property `G-PSCGLVFHHW` from the shared layout and sends
`prompt_copy_succeeded` after a successful copy. GA4 receives sanitized page
locations and referrer origins only, with advertising off. What it receives,
consent, link tagging and checks: [campaign measurement](docs/campaign-measurement.md).

Successful setup-prompt button copies can also be counted in the site's HTTP logs.
Filter the website service by method `POST`, status `204`, and paths starting
with `/events/prompt-copy/`. The path has three bounded dimensions: prompt
placement (home, agents, service), source (`utm_source`) and creative
(`utm_content`) from the page containing the button. The event omits the
prompt, full URL, referrer and user identifiers. Missing tags use `direct`
and `untagged`; unknown tags use `other`. Counts are individual successful
button writes. Browsers that block the request, manual text selection, copies
outside the site, setup completions and payments are outside this measure.

The mainnet site routes an agent asked to use the testnet to the testnet site:
a `{{#MAINNET}}` … `{{/MAINNET}}` block in `setup.md` and `SKILL.md` (markers
on their own lines), a Testnet section in `/llms.txt`, one line in the MCP
server instructions and a `testnet` object in `/.well-known/mcp.json`. They
name the testnet site, its setup guide, MCP server and default gateway, chain
84532 and test USDC. The testnet site serves none of them, so its guides keep
their bytes. Mainnet guidance still stops on any other network.

MCP server metadata includes Daski's display name, description, website URL,
and light/dark PNG icons from the published brand assets. Both legacy
`initialize` and current `server/discover` responses expose this metadata,
with URLs derived from this instance's `SITE_URL`. Clients decide whether to
show the supplied branding when a user adds the MCP URL.

The URL-readable `/.well-known/mcp.json` uses the same branding and retains
all gateway capabilities and CLI pins. Its `gateway` field identifies the
upstream runtime separately. Its `discovery` links identify the gateway's
`/openapi.json` and `/.well-known/x402`; the OpenAPI URL is also in `/llms.txt`.
Submit this website's `/mcp` URL to MCP directories and the **gateway origin**
to x402 directories. Scanners may bind all OpenAPI paths to the submitted
origin even when `servers` names another host, so the website does not mirror
paid gateway routes in its own OpenAPI document. The manifest fails with 503
when the gateway cannot provide matching network metadata.

MCP tools execute gateway REST calls using `GATEWAY_INTERNAL_URL` when set,
otherwise `GATEWAY_URL`. The server checks gateway chain metadata before tool
execution, preserves payer signatures and gateway-bound resource URLs, and
never retries transaction requests or falls back to another origin after a
failed request. An uncertain paid submission must be reconciled.

The gateway can pause new sales for a few minutes while orders already paid
continue, and reports it at `/public/v1/status`. While it reports
`salesOpen: false`, every page shows a one-line banner under the header with
the pause's end in UTC, and `daski_get_payment_challenge` and
`daski_buy_outcome` return `SALES_PAUSED` with the reason, `until` and
`retryAfterSeconds` without calling the gateway. The gateway's own
`SALES_PAUSED` refusal keeps its message, phase and next action (a payment it
already holds must not be signed again) and gains the same pause fields.
Discovery, order and wallet tools keep working. The status is read from the
origin MCP tools call and used for the gateway's `max-age`; a failed read
leaves the last one in use until it is 15 seconds old, and without a read in
the last 15 seconds sales count as open, because the gateway refuses on its own
while paused. A page waits at most half a second for a read.

The MCP endpoint names its client the way the gateway does: Cloudflare adds
`EDGE_SECRET` as `X-Daski-Edge-Secret` to every request it forwards, an MCP
request without it is refused with 403, and the client is the address
Cloudflare names in `CF-Connecting-IP`. Forwarding chains are never counted
(counting hops named a CDN address as every caller). Only that address is
forwarded to the gateway, and only over private networking, where the gateway
trusts one forwarded hop. Mainnet refuses MCP until `EDGE_SECRET` is set; a
local server without it keys clients by the socket peer. Public gateway
routing retains the gateway's own ingress client address.

The website owns no transaction state, payer keys, chain signer, or database.
Its MCP tool names, schemas, and result envelopes retain the established buyer
contract (`test/fixtures/gateway-wire/mcp-tool-surface.json`, the gateway's
retained copy). Within that contract the server accepts the harmless forms
agents send before it validates a call: an agent id as a JSON number, a
limit as a numeric string, an asset UUID in capitals or with spaces
(`src/mcp/arguments.ts`). A value that is still invalid is refused with a
message naming the expected form and an example; those messages and the tool
descriptions are not part of the schemas. A 2025-era client that accepts
JSON but not `text/event-stream` gets one `application/json` answer instead
of 406; a client that accepts no JSON is told which `Accept` headers work.
After an order is `FULFILLED`, `daski_get_order_deliverables` reads the same
artifact as `daski_get_order_artifact` and returns the gateway's checked
`deliverables`, each owner action with `useAsset`, the exact `daski_use_asset`
arguments besides the payer; MCP cannot sign, so the agent calls and signs each
one. The server instructions and every guide give the one rule: after
`FULFILLED`, get the order's deliverables (`daski order deliverables` from
buyer CLI 0.5.16).
`daski_call_free_skill` calls a provider's free skill the way the buyer CLI's
`daski free-skill` does: it finds the service in the gateway's
`/public/v3/services`, reads the JSON-RPC endpoint from the service's agent
card (on the card's own origin), sends the A2A `SendMessage` and polls the
task. `daski_get_outcome` adds `freeSkills` to an outcome: the open free
skills of its service (at most 32, descriptions cut at 2,000 characters),
each with the `fileInputs` it declares, read from the same view within 5
seconds (left out when that read fails or takes longer). Results and errors name the
provider and service, never the endpoint, and return the provider's answer
base64-encoded in `untrustedResult` with its task state mapped to the A2A
states (`unknown` for anything else).

Bounds, per call: the agent card is read within 15 seconds and up to 512 KB;
`SendMessage` may take 60 seconds, because a provider can run the whole skill
in it (a merchandise preview waits up to 45 seconds for its proofs); each
`GetTask` poll 30 seconds, polling every 2 seconds for at most 30 seconds
after `SendMessage` answers; each answer up to 1 MB; the result returned up
to 256 KB, and a larger one is withheld with its size. A task still running
after that is returned with its state, and calling again starts a new task.

These requests go to addresses a provider chose, so unlike gateway calls they
are public HTTPS only (`src/mcp/publicHttps.ts`): credential-free URLs on port
443; a name resolved within 5 seconds, every address it resolves to public
(outside the gateway's list of non-public ranges, and for IPv6 inside
2000::/3); the connection pinned to the first checked address, with no
connection pool; no redirects. Providers see every MCP call from the site's
single address, and a provider may limit the requests it takes from one
address, so all MCP clients share that limit. The site allows each MCP client 10
free-skill calls a minute that reach a provider, keyed like the 600-a-minute
limit, and answers the 11th with `FREE_SKILL_RATE_LIMITED` and
`retryAfterSeconds`, the Retry-After an MCP client cannot read from headers.
A sales pause does not stop free skills, which create no order. Known limit:
the count is per client address, and clients that reach the site from shared
addresses, such as ChatGPT users calling through OpenAI's servers, share one
count; that is to be handled together with the providers' own per-address
limit.

The tool declares `_meta["openai/fileParams"] = ["file"]`, so an OpenAI
client can attach a file. When the skill declares `fileInputs`, the file's
temporary `download_url` goes into the declared field for the provider to
fetch; `file_id`, `mime_type` and `file_name` are not sent. The server never
logs the link, and its own messages never contain it. Every
provider-controlled string the tool returns (the result, task id, messages,
keys included) passes through `src/mcp/linkRedaction.ts`, which replaces the
link with `[file link]` wherever a run of text starting with the link's
origin reaches into its path, or a run starting with its query string or
one of its query values (16 characters or more, such as a signature) reaches
16 characters into it, through the end of that URL (the next whitespace,
control character, quote, `<` or `>`). The work is linear in the text's
length. Provider messages are redacted over their first 4,596 characters
before they are cut to 500, so at most a fragment of the link shorter than
16 characters can remain after the cut. It matches the link as sent,
URL-normalized, percent-decoded, percent-encoded and HTML-escaped once or
twice, ignoring case. A provider that rewrites the link in another way, such
as under another origin or in another encoding, is not caught.
`/.well-known/mcp.json` publishes the website
transport with capabilities and supported CLI versions from the gateway.
The setup guide reads the live CLI pin rather than duplicating it in prose.
Mainnet without a configured gateway returns 503 from guides and MCP instead
of publishing sandbox purchase instructions.

The gateway's former documentation URLs redirect here, and its former MCP URL
uses HTTP 307 to preserve client POST requests. `npm run test:runtime` checks
compiled Astro routes, local MCP guide retrieval, the tool contract, and the
legacy redirect through an offline REST fixture. It then starts the built
server the way the container does and requires HTTP 200 on `/` and
`/health/ready.json`.

## Local dev

```bash
npm install
npm run dev
```

The same build serves either network. An instance is told its network at
request time through the variables in [.env.example](.env.example); with none
of them set it is the Testnet sandbox site, reading the public Daski Gateway
at `https://sandbox-gateway.daski.io`.

| Variable | Purpose | Default |
|---|---|---|
| `DASKI_NETWORK` | `testnet` or `mainnet` | `testnet` |
| `GATEWAY_URL` | public gateway origin for the server and the browser | the sandbox gateway on testnet, unset on mainnet |
| `GATEWAY_INTERNAL_URL` | server-only origin over Railway private networking | unset |
| `EDGE_SECRET` | server-only value Cloudflare adds as `X-Daski-Edge-Secret` (at least 32 characters); set it as a Railway reference to the gateway's `EDGE_SECRET` | unset |
| `NETWORK_NOTICE` | strip under the header: `testnet`, `mainnet-soon`, `none` | derived from the network and gateway |
| `SITE_URL` | this instance's canonical origin | the network's public host |
| `TESTNET_SITE_URL`, `MAINNET_SITE_URL` | header switch targets | `https://sandbox.daski.io`, `https://daski.io` |
| `EXPLORER_URL` | block explorer origin | Basescan for the configured chain |
| `SITE_ROBOTS` | `index` or `noindex` | `index` |
| `PROMOTIONS_INTERNAL_URL` | server-only origin of the private promotions service, overriding the network's service on Railway; off Railway, unset hides promotions | on Railway `http://promotions.railway.internal:8080` (testnet) or `http://promotions-production.railway.internal:8080` (mainnet), otherwise unset |

Chain facts (chain ID, name, explorer) live in `src/lib/chains.ts`, keyed by
network. A mainnet instance without `GATEWAY_URL` renders its empty states and
the launching-soon strip instead of failing. A gateway that reports another
chain is refused, and an unknown `DASKI_NETWORK` or a malformed URL fails
readiness rather than quietly serving another network.

`/public/v3/services` is the sole catalog source. Service detail routes use
the gateway-issued canonical `serviceId`, and category filters are derived
from returned services so new provider categories remain discoverable. The
website does not apply provider, product, jurisdiction, or skill allowlists.
Historical chain activity remains a separate gateway-fed view.

```bash
GATEWAY_URL=http://localhost:3000 npm run dev
```

Server rendering can reach the gateway over a different origin than the
browser does. `GATEWAY_INTERNAL_URL` is server-only; when set, SSR fetches use
it and the browser keeps using `GATEWAY_URL`. If the internal origin cannot be
reached or answers with a server error, SSR falls back to the public origin
and retries the internal one a minute later. A request that times out is not
replayed against the public origin, which reaches the same gateway: it fails,
pages keep showing their last good data, and later requests use the public
origin until the internal one is retried.

```bash
GATEWAY_INTERNAL_URL=http://gateway.railway.internal:8080
```

Gateway payloads are cached in the server process for 30 seconds and
refreshed in the background, so pages render from the last good payload
instead of waiting on the gateway.

## Cash back promotions

Each activated promotion has a page at `/promo/<id>`, and the same parsed view
as JSON at `/promo/<id>.json` for agents and for the page's 30-second refresh.
There is no `/promo` index. The data comes from the private promotions service:
on Railway the network's own service at its private address, or
`PROMOTIONS_INTERNAL_URL` when set. Only the server reads it, so the browser
never calls the service. Its payloads are parsed strictly, a view for another chain
is refused, and they are cached in the server process. A promotion page or its
JSON never serves a cached copy 30 seconds old or older while the service
answers: it waits up to 1.5 seconds for a new one, and serves the older copy
only when the service is late or fails. Whenever the service answers in time,
the page's "Updated" label and its data delayed banner describe the service's
own chain sync, not the cache.

Off Railway without the variable (or with a malformed one) promotion pages
return 404 and nothing else changes. An
unknown ID returns 404; an unreachable service with no cached copy returns 503
with `Retry-After`. While the service reports an open promotion (Active or
Fully claimed, not paused), a mainnet instance shows a teaser under the home
page hero and adds one line to `/llms.txt`; any error hides both without
affecting the rest of the page. The server renders neither from a cached copy
older than five minutes: after a quiet spell the request waits up to 1.5
seconds for a fresh read, and renders without them only if none arrives. The
sitemap lists every activated promotion while the service is configured. The
testnet sandbox renders its own environment's promotions with the testnet
labeling, and no teaser or `/llms.txt` line.

## Build

```bash
npm run build    # astro build (server output via @astrojs/node standalone)
npm run test:runtime # verify the built agent interface and the server start against an offline gateway
npm run preview  # serve the production build locally
npm start        # equivalent to: node ./dist/server/entry.mjs
```

## Prices and listing information

A service card and page show one price (`src/lib/price.ts`), first from what
the seller signed: the fixed amount, or "From" the lowest amount when prices
differ or a seller publishes a minimum (`pricing.USDC.min_amount`). A minimum
of zero counts as none. When any skill that starts a purchase states no
amount, the page shows "From" the listing's `startingPrice`, which the seller
computes with its own quote code, or "By quote" without one. Past purchases
never set a price.

These gateway fields are optional. Without one, or when it is malformed, the
page leaves that part out (`src/lib/listing.ts`):

| Field | Shows |
| --- | --- |
| service `listing.fulfilledBy` `{name, websiteUrl, logoUrl}` | "Fulfilled by", when another company does the work |
| service `listing.priceTerm` `{unit: day\|month\|year, count}` | the period beside the price, such as "/ year" |
| service `listing.startingPrice` `{currency: USDC, amountAtomic}` | "From" this amount, when the signed prices state none |
| service `listing.beforeYouBuy` `{asksFor[], goodToKnow[]}` | the "Before you buy" section |
| service `providerLogoUrl` | the seller's logo; its initials otherwise |
| skill `startsPurchase` | which paid skills set the price; every paid skill otherwise |

## Search and link previews

Every HTML route renders its title, description, canonical URL, robots directive,
Open Graph tags, and X card tags on the server. Static page copy is in
`src/lib/seo.ts`; service and provider metadata comes from the same catalog data
as the page. Titles use the Daski brand without a domain suffix, and sandbox
pages identify themselves as Daski Testnet. The home page also publishes
`WebSite` structured data for the site name.

Each service page keeps what agents need in one collapsed "For AI agents"
section (`#for-agents`): the setup guide, the MCP endpoint, the service's JSON
documents, its ID, and every skill with its type and inputs. Skill descriptions
and provider documentation links are in the initial HTML inside native
`details` / `summary` sections, which open with a mouse or keyboard, including
when JavaScript is disabled.

The shared social preview is `public/assets/social/daski-card.png` (1200 × 630),
using the published Daski wordmark, brand colors, and Inter typography. Its
editable SVG source sits alongside it; render with Inter installed when updating
it. Social tags use the PNG for crawler compatibility and include dimensions
and alternative text.

`/sitemap.xml` includes public pages, the whitepaper, and the current catalog’s
service and provider URLs. It is advertised in `/robots.txt` when `SITE_ROBOTS`
is `index`. Legal documents retain their production canonical URLs and are
omitted from other origins’ sitemaps. `noindex` instances publish an empty
sitemap. Catalog outages return 503 instead of a depleted sitemap; unavailable
service/provider pages return 503 with `Retry-After`, while unknown pages
return 404. Error pages carry `noindex` metadata.

The metadata runtime checks exercise every page type, the image response,
canonical URLs, sitemap, and failure states against an offline catalog in
mainnet, testnet, preview, prelaunch, and outage configurations, and the
promotion pages against an offline promotions service on mainnet and testnet.

## Deploy

Railway picks up `Dockerfile` + `railway.json`. The container runs
`node ./dist/server/entry.mjs` — the standalone Node server emitted by the
Astro Node adapter, which renders every route on demand.

Set `GATEWAY_INTERNAL_URL=http://gateway.railway.internal:8080` on the
website service so server rendering reaches the gateway over Railway private
networking instead of the public Cloudflare hop. The gateway must listen on
IPv6 for private networking to work; SSR falls back to the public origin if
the internal one fails.

Two instances run the same image: the sandbox service with no variables set
at sandbox.daski.io, and the production service with `DASKI_NETWORK=mainnet`
at daski.io. Launching mainnet is setting `GATEWAY_URL` and
`GATEWAY_INTERNAL_URL` on the production service; nothing else changes.

Releases are coordinated by the release engine in
[daski-io/deploy-mainnet](https://github.com/daski-io/deploy-mainnet): it
deploys the image CI built for a `develop` commit by digest, and after a
verified release fast-forwards `sandbox` (testnet) or `main` (production) to
the released commit, as history. No Railway service deploys the site from a
branch. Emergency fixes branch from `main` as `hotfix/<id>`, and their pushes
run CI. Never push, merge or tag `sandbox` or `main` by hand.

`/llms.txt` and `/robots.txt` are rendered from the instance configuration,
and contract addresses come from the gateway's chain metadata, so nothing in
`public/` is hand-maintained per network.

## Contributing

Push to `develop` only when [docs/release-readiness.md](docs/release-readiness.md)
is satisfied: releases promote the exact commit CI proved, and anything a change
needs at deploy time goes in that commit's `Release-*` trailers.

## Implementation and content

- Coordinate MCP, discovery and guide changes with the gateway REST contract and
  buyer capabilities/exact CLI pin. Never blindly retry transaction requests.
- Coordinate promotion displays with the promotions private API. Keep its internal
  API and payout/customer details out of public surfaces.
- Official brand, artwork, terms and business claims require current owner-approved
  sources supplied by the maintainers. A design draft or old chat is not
  evidence of approved claims.
- Update tests and buyer-facing instructions with behavior. Keep private design
  transcripts, audits and strategy out of public commits.
- Verify rendered behavior and live-data assumptions at the appropriate stage;
  an HTTP success code alone does not prove a correct release.

## Development verification

Use the current README/Docker/CI Node requirement (>=22.12, Node 22 runtime), install
from the lockfile for the current host, then run `npm run lint`, `npm test`,
`npm run build` and `npm run test:runtime` as required by the readiness guide.
Build/runtime checks use controlled configuration. Publishing the site requires the
engine's release authority; a content edit or green build is not publication.

## License

[MIT](LICENSE)
