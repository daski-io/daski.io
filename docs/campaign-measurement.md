---
title: Campaign landing and prompt-copy measurement
status: canonical
authority: current repository implementation
owner: repository maintainers
effective-date: 2026-12-06
last-verified: 2026-12-06
supersedes: none
superseded-by: none
sensitivity: public-safe
related-repositories: daski-io/daski.io
review-trigger: change to the collector, the visit rules, the report or the stored fields
---

# Campaign landing and prompt-copy measurement

The question this answers: for each campaign placement, what fraction of
eligible browser visits to a page led to a successful copy of the setup
prompt?

```
visit_to_copy_rate = distinct converted eligible visits / distinct eligible landing visits
```

Two independent measures run on the site:

- **GA4.** The production property `G-PSCGLVFHHW` on the mainnet site, loaded
  once by the shared layout. It records page views and one
  `prompt_copy_succeeded` event, with no parameters, after the setup prompt
  is written to the clipboard. Check it in GA4 Realtime and DebugView.
- **First-party.** Visits, copies and a placement registry in the website's
  own Postgres database, read through an authenticated report. This is the
  measure placements are compared with.

The earlier request-log counter (`POST /events/prompt-copy/<placement>/<source>/<creative>`)
keeps running unchanged, so its historical series continues.

## GA4

`src/lib/measurement/ga.ts`. The tag loads after the page is visible and is
not in the first-byte HTML. GA4 receives the page's origin and path with
only the UTM tags and a well-formed `ref`, and the referrer's origin, never a
full referrer or other query values. Advertising storage, user data,
personalization and Google signals are off everywhere. In the EEA, the
United Kingdom and Switzerland analytics storage is denied by default, so
GA4 receives cookieless measurement there. A browser that sends Global
Privacy Control or Do Not Track does not load the tag.

The mainnet site uses the production property by default.
`GA4_MEASUREMENT_ID` names another property or turns the tag `off`; the
testnet site loads GA4 only when it names a property.

Run GA4 checks (Realtime, DebugView) from outside the EEA, the United
Kingdom and Switzerland: there the tag sends cookieless pings, which those
views do not show.

## Placement registry

Each test variant (arm) gets one stable, opaque reference per placement,
registered before the link is published. The reference describes a placement,
not a person: anyone can share it. A link carries it as `ref`, for example:

```
https://daski.io/service/<id>?utm_source=reddit&utm_medium=organic_social&utm_campaign=exp-owned&utm_content=offer&ref=owned-offer-a
```

A reference is 1–64 lower-case letters, digits and inner hyphens. One
registration maps it to the experiment, arm, placement, channel, medium,
creative, intended destination (`/`, `/agents` or `/service/<id>`) and,
optionally, the UTM values its link carries.

```bash
# Register (admin token). Repeating an identical registration returns it (200).
curl -sS -X POST "$SITE/measurement/v1/placements" -H "authorization: Bearer $MEASUREMENT_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{
    "ref": "paid-offer-a", "experiment": "EXP-PAID", "arm": "A", "placement": "paid-ad",
    "channel": "reddit", "medium": "paid_social", "creative": "Offer",
    "destination": "/service/0x…",
    "utm": {"source": "reddit", "medium": "paid_social", "campaign": "exp-paid", "content": "offer"}
  }'

# Verify before publishing (report or admin token), or list every registration without ?ref=.
curl -sS "$SITE/measurement/v1/placements?ref=paid-offer-a" -H "authorization: Bearer $MEASUREMENT_REPORT_TOKEN"

# Retire (admin token). Later entries with it count as unknown.
curl -sS -X POST "$SITE/measurement/v1/placements/paid-offer-a/retire" -H "authorization: Bearer $MEASUREMENT_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"reason": "test ended"}'
```

The registry refuses, with 409, a different binding for a registered
reference, a retired reference, and a second active reference for the same
experiment, arm and placement. A registration never changes and is never
deleted, so historical reports keep their mapping; the database enforces
this. Each network's site has its own registry.

**Attribution.** A registered, unretired reference is the attribution, with or
without UTM tags. Supplied UTM values that differ from the registration keep
the registered attribution and count as a UTM mismatch. An unregistered,
malformed, retired or repeated `ref` makes the visit unknown and clears any
earlier arm for that entry. UTM tags without a reference keep the existing
bounded source label (`reddit`, `x`, … or `other`) and no arm. No tags is
direct.

## Visits and copies

`src/lib/measurement/visit.ts` holds the rules; the browser runtime
(`browser.ts`) and the acceptance fixtures run the same code.

- **Visit.** A random identifier in the tab's `sessionStorage`. One
  `landing_view` when a supported page (home, agents or a service page)
  renders visibly; prerendered pages wait for activation. Reload,
  back/forward and following one of the site's own links in the same tab
  keep the visit and its arm; other pages keep it alive without landing.
  An entry from outside the site starts a new visit from its URL, even during
  the previous one: a tagged link with its reference, an untagged arrival
  (another site's link, a typed URL, a bookmark) as direct. A navigation is
  the site's own when its referrer is the site or it follows a same-origin
  link clicked in the tab moments before. After 30 minutes without a page or
  a copy, the next one starts a new visit: from its URL when it is an entry
  from outside, otherwise direct. A fresh tab starts from its own URL.
- **Successful copy.** One `prompt_copy_succeeded` after the Copy button's
  clipboard write resolves, in the visit live at that moment. A denied or
  failed write records nothing. A second deliberate copy is a second copy
  action in the same converted visit. Copies outside the site's button (a
  prompt copied from a post, a guide request, a link preview, an ad click)
  are not website copies.
- **Delivery.** Events queue in `sessionStorage` and go to
  `POST /measurement/v1/events` in batches under 12 KiB (the collector
  takes 16 KiB) with a stable event ID, so retries, reloads and the beacon
  sent when the page is hidden or left store each observation once. 429 and
  5xx are retried; the queue survives page loads for 24 hours. The collector corrects
  the browser's clock skew and drops observations more than 48 hours old.
  Landing and copy may arrive in any order: a visit converts once both are
  stored, and a copy without its landing is reported as unmatched.
- **Traffic classes.** `qa`: a session opened with a signed QA token. 
  `automated`: crawler, preview and headless user agents and browsers that
  report automation. `customer`: every other browser visit, the eligible
  denominator. Link previews, crawlers that run no script, prefetches and
  prerenders that are never shown record nothing.

### QA sessions

```bash
curl -sS -X POST "$SITE/measurement/v1/qa-tokens" -H "authorization: Bearer $MEASUREMENT_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"label": "release-qa", "hours": 24}'
```

Open the placement's link with `&daski_qa=<token>` in a fresh tab. Every
event of that tab's visits counts under `qa` with the label, for as long as
the tab lives; an expired, altered or malformed token still counts as QA,
labeled `unverified`, never as a customer. `qaLabel=<label>` in the report
counts one session label only. GA4 does not receive the token.

## Report

```bash
curl -sS "$SITE/measurement/v1/report?from=2026-12-07T00:00:00Z&to=2026-12-08T00:00:00Z&experiment=EXP-PAID" \
  -H "authorization: Bearer $MEASUREMENT_REPORT_TOKEN"
```

An exact half-open UTC interval, at most 366 days, optionally filtered by
`experiment`, `arm`, `placement`, `ref`, `traffic` (`customer`, `qa`,
`automated`) and `qaLabel`. Visits are grouped by their landing time; every later copy of
a visit counts in that visit's cohort. One row per registered placement
matching the filters (zeros when unobserved), and, without a registry filter,
rows for direct, unknown and each UTM-only source label. For each traffic
class a row gives `visits`, `convertedVisits`, `copyActions`,
`unmatchedCopies`, `utmMismatchVisits` and `visitToCopyRate`.

`dataCutoff` is the read time: events received later, including late
retries and copies of still-open visits, are added by a later read.
Coverage is checked over the interval and the 30 minutes after it, when its
visits' copies most often arrive, up to the cutoff (`checkedThrough`).
`coverage.status` is:

- `complete`: the collector recorded every minute of that window, with no
  collector error and no unavailable interval, and the window has passed. A
  visit that stays active longer, or a browser retrying queued events for up
  to a day, can still add to it;
- `provisional`: covered so far, but the window has not passed;
- `incomplete`: a minute without collector coverage, a minute in which the
  collector failed to store a batch (`collectorErrorMinutes`, even when
  browser retries later recovered every event), or an unavailable interval.
  Counts are shown and every rate is `null`.

A rate is also `null` with no visits. A covered interval with no
observations reports zeros. `coverage.firstCoveredAt` is the first minute
ever covered.

**Coverage.** Each instance records every minute in which it could write to
the database while measurement was on. When measurement fails in a way the
minutes do not show, mark the interval:

```bash
curl -sS -X POST "$SITE/measurement/v1/unavailable" -H "authorization: Bearer $MEASUREMENT_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"from": "…Z", "to": "…Z", "reason": "…"}'
```

## Turning it off

```bash
curl -sS -X PUT "$SITE/measurement/v1/switch" -H "authorization: Bearer $MEASUREMENT_ADMIN_TOKEN" \
  -H 'content-type: application/json' -d '{"enabled": false}'
```

Every instance stops collecting and stops loading GA4 within about 20
seconds, without a deploy. Browsing, the Copy button, MCP and checkout do not
depend on measurement in either state. Minutes while it is off are
uncovered. A process that has not read the switch yet (just started, or its
database unreachable since it started) neither collects nor loads GA4, and
its collector asks browsers to retry, so a switch set to off stays off. Unsetting `MEASUREMENT_DATABASE_URL` also turns first-party
measurement off; `GA4_MEASUREMENT_ID=off` turns GA4 off.

## What is stored

`measurement_events` holds, per event: schema version, kind, event ID, visit
ID, observed and received UTC times, surface, service ID on a service page,
source class with the registered reference or the bounded UTM source label,
the UTM mismatch flag, traffic class and QA label. No URL, free-text UTM
value, referrer, prompt text, clipboard content, wallet address, email, IP
address, user agent or device fingerprint is stored. Visit and event IDs are
never in a URL or the copied prompt. The collector accepts same-origin
requests only and limits each client to 120 events a minute, keyed on the
address Cloudflare names; requests that bypass the edge share one limit.

## Known limits

- A browser without `sessionStorage` (blocked storage) is not measured,
  rather than counted once per page. Blocked requests (content blockers) are
  not measured. Neither is visible as uncovered minutes.
- A duplicated tab copies `sessionStorage` and continues the same visit.
- A same-tab navigation made by script, without a referrer or a clicked
  link, counts as an entry from outside and starts a direct visit.
- The collector is a public endpoint, like any web analytics: a determined
  client can send events. The same-origin check and the per-client limit
  bound it; the report shows counts per traffic class.
- One person can make several visits; the measure is browser visits.
