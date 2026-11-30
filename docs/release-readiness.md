---
title: Release readiness
status: canonical
authority: current release-engine implementation and approved owner decisions
owner: repository maintainers
effective-date: 2026-10-16
last-verified: 2026-10-16
supersedes: split-coordinator and pre-handover descriptions where inconsistent
superseded-by: none
sensitivity: public-safe
related-repositories: daski-io/daski.io; daski-io/deploy-mainnet
review-trigger: release process, interface or CI change
---

# Release readiness

Releases are run by the release engine in the coordinator
([daski-io/deploy-mainnet](https://github.com/daski-io/deploy-mainnet)) for both
sandbox and production. Its current `README.md` and engine runbook define the
owner-authorized release entrypoint and any additional GO stops. Even `prep`
can sign a catalog epoch or propose a governance batch; it is not an unsigned
local check. The engine checks that CI
passed on the exact `develop` commit and deploys the image CI built
(`ghcr.io/daski-io/daski.io:<sha>`, recorded by the Release image workflow) by
digest; no service deploys from a branch. `develop` must therefore always be
releasable.

## Definition of done for develop

- CI is green on the pushed commit: the `verify` job (`npm run lint`,
  `npm test`, `npm run build`, `npm run test:runtime`) and the `handoff` job in
  `.github/workflows/verify.yml`, and the `image` job in
  `.github/workflows/release-image.yml` that builds and pushes the image, then
  scans the pushed digest with Trivy 0.67.2 (pinned by digest): a fixable
  MEDIUM-or-higher OS or Node package advisory fails it. The Dockerfile keeps
  this green by installing Debian's patched PCRE2, Perl, APT, PAM, zstd and zlib
  (`libpcre2-8-0=10.42-1+deb12u2`, `perl-base=5.36.0-7+deb12u4`,
  `apt=2.6.2 libapt-pkg6.0=2.6.2`, `libpam0g`, `libpam-modules`, `libpam-modules-bin` and `libpam-runtime` at `1.5.2-6+deb12u3` for CVE-2025-6020, `libzstd1=1.5.4+dfsg2-5+deb12u1` for CVE-2026-124851 and `zlib1g=1:1.2.13.dfsg-1+deb12u1` for CVE-2026-85091 and CVE-2026-27171, as the gateway and provider do) and by removing npm/npx from the runtime stage. When the
  scan flags the base image, refresh its digest as the Dockerfile describes.
- A new environment variable read by the site is declared in a
  `Release-Variable` trailer on the commit that introduces it (see below).
- Never push, merge or tag `sandbox` or `main` by hand. After a release is
  verified serving, the release engine fast-forwards `sandbox` (testnet) or
  `main` (production) to the released commit, as history; neither branch
  deploys anything. The testnet sandbox has been released this way since
  2026-10-04, as has production. The retired coordinator is not the release
  path for either handed-over target.
- Emergency fixes branch from `main` as `hotfix/<id>`. Their pushes run the
  `verify` workflow and build their image the same way. The release engine
  deploys the hotfix image only when it descends from what the target serves,
  and once it serves, `main` is merged into `develop` at once (drilled on the
  testnet sandbox with `hotfix/drill-2026-10-06`).

## Hand-off to the release agent

The release agent reads nothing but your commits. If a change needs anything at deploy time beyond its image, put it in git trailers on the commit that needs it, one per line at the end of the commit message:

```
Release-Variable: daski-website GATEWAY_INTERNAL_URL=staged before-deploy
Release-Owner-Task: Update the DNS record for the new marketing subdomain
Release-Rollback: the previous deployment serves the old value
```

- `Release-Variable`: service is `gateway`, `provider` or `daski-website`; the value is a literal or `staged`, meaning the owner sets the real value on Railway and the commit never carries a secret; the timing is `before-deploy` or `after-deploy`. A later commit overrides an earlier one for the same service and variable. A key you add to `.env.example` must appear in a `Release-Variable` trailer; write `Release-Variable: none NAME` when it needs no deployment change.
- `Release-Requires`: an environment operation the owner must authorize: `new-epoch`, `reregister:<service>` or `contract-upgrade`.
- `Release-Scenarios`: the acceptance scenarios the change touches, so the release runs them.
- `Release-Owner-Task`: work only the owner can do after the release. It is listed once in the release summary and never asked during the release.
- `Release-Rollback`: one line on how to undo the change if the release is rolled back.

Do not write runbooks or instructions for the release agent anywhere else. CI runs `scripts/check-release-trailers.mjs` over every pushed commit.
