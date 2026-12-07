---
title: Campaign landing and prompt-copy measurement
status: canonical
authority: current repository implementation
owner: repository maintainers
effective-date: 2026-12-07
last-verified: 2026-12-07
supersedes: the first-party measurement store of 2026-12-06, removed before release
superseded-by: none
sensitivity: public-safe
related-repositories: daski-io/daski.io
review-trigger: change to the GA4 tag, its consent defaults or the events it sends
---

# Campaign landing and prompt-copy measurement

Google Analytics 4 measures campaign landings and setup-prompt copies. The
website keeps no measurement data of its own.

## What the site sends

- **The tag.** The shared layout tells every page which property to load;
  `src/lib/measurement/browser.ts` loads gtag.js once the page is visible
  (a prerendered page waits for activation). The tag is not in the first-byte
  HTML. The mainnet site uses the production property `G-PSCGLVFHHW`;
  `GA4_MEASUREMENT_ID` names another property or turns the tag `off`. The
  testnet site loads GA4 only when `GA4_MEASUREMENT_ID` names a property.
- **Page views.** GA4's own, with a sanitized page location: origin, path,
  the UTM tags (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`,
  `utm_term`, each up to 100 characters) and a well-formed `ref`. Every other
  query value is dropped. The referrer is cut to its origin. The same values
  apply to every later event on the page.
- **`prompt_copy_succeeded`.** Sent once per successful click of the setup
  prompt's Copy button, after the clipboard write resolves, with no
  parameters. A denied or failed write sends nothing. Copies made outside the
  button (selecting the text, a prompt copied from a post) are not counted.

## Consent and privacy

The site has no consent banner and adds none. Advertising storage, user data,
personalization and Google signals are off everywhere. In the EEA, the United
Kingdom and Switzerland analytics storage is denied by default, so GA4
receives cookieless measurement there. A browser that sends Global Privacy
Control or Do Not Track does not load the tag. The prompt text, the clipboard
and wallet details never reach GA4.

## Attributing placements

GA4 attributes a session, and every copy in it, to the UTM tags of the link
that started it. Give each placement and arm its own combination of
`utm_source`, `utm_medium`, `utm_campaign` and `utm_content`: two arms that
share all four cannot be told apart, for example an organic post and a paid
ad with the same headline need different `utm_medium` or `utm_campaign`
values. A `ref` stays visible in the page location for reference. Report
copies per session by session campaign and session manual ad content.

Tag QA visits with their own `utm_campaign` (for example `qa-<date>`) so they
can be filtered out.

## Checks

- Realtime shows a page view within a minute of a visit to the mainnet site.
- DebugView shows `prompt_copy_succeeded` after a copy (enable debug mode with
  the Google Analytics Debugger extension or Tag Assistant).
- Run both from outside the EEA, the United Kingdom and Switzerland: there the
  tag sends cookieless pings, which those views do not show. Content blockers
  stop the tag too.

The earlier request-log counter (`POST /events/prompt-copy/<placement>/<source>/<creative>`,
README) keeps running unchanged, so its historical series continues.
