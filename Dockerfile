# syntax=mirror.gcr.io/docker/dockerfile:1
# One base for every stage, pinned by digest: the sandbox and production build
# the same commit days apart, so the base must not drift between them. The
# explicit bookworm tag keeps the Debian package pins below valid if the
# node:22-slim alias moves to a newer Debian. To refresh it when the image scan
# flags the base, run `docker buildx imagetools inspect node:22-bookworm-slim`,
# copy the top-level Digest (the manifest list) here, then rebuild and test the
# image. Docker Hub images, this base and the syntax frontend above, come
# through Google's mirror with the same digests: anonymous Docker Hub pulls
# from shared CI runners hit its rate limit.
ARG NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim@sha256:de170b39439eb0e5a3444ad7d60b015614a381e10fecae2e30ec9e735122f38d
FROM ${NODE_IMAGE} AS base
# Debian security updates for PCRE2, Perl, APT, PAM (CVE-2025-6020), zstd (CVE-2026-124851) and zlib
# (CVE-2026-85091, CVE-2026-27171) in the Node image, the versions the
# gateway and provider images install. The develop image scan
# (release-image.yml) fails on fixable MEDIUM+ findings. shadow-utils
# (CVE-2026-150246): login and passwd 1:4.13.1+dfsg1-0+deb12u1. util-linux
# (CVE-2026-53613, CVE-2026-13595, CVE-2026-27456) and glibc (CVE-2026-136270,
# CVE-2026-115819, CVE-2026-121758): the versions the gateway image, on this
# same base, installs.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libpcre2-8-0=10.42-1+deb12u2 perl-base=5.36.0-7+deb12u4 \
    apt=2.6.2 libapt-pkg6.0=2.6.2 \
    libpam0g=1.5.2-6+deb12u3 libpam-modules=1.5.2-6+deb12u3 libpam-modules-bin=1.5.2-6+deb12u3 \
    libpam-runtime=1.5.2-6+deb12u3 libzstd1=1.5.4+dfsg2-5+deb12u1 zlib1g=1:1.2.13.dfsg-1+deb12u1 \
    bsdutils=1:2.38.1-5+deb12u4 libblkid1=2.38.1-5+deb12u4 libmount1=2.38.1-5+deb12u4 \
    libsmartcols1=2.38.1-5+deb12u4 libuuid1=2.38.1-5+deb12u4 mount=2.38.1-5+deb12u4 \
    util-linux=2.38.1-5+deb12u4 util-linux-extra=2.38.1-5+deb12u4 \
    libc6=2.36-9+deb12u15 libc-bin=2.36-9+deb12u15 \
    login=1:4.13.1+dfsg1-0+deb12u1 passwd=1:4.13.1+dfsg1-0+deb12u1 \
 && rm -rf /var/lib/apt/lists/*

FROM base AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json astro.config.mjs ./
COPY public ./public
COPY src ./src
COPY scripts/release-capabilities.mjs ./scripts/release-capabilities.mjs
ARG RAILWAY_GIT_COMMIT_SHA
ARG SOURCE_SHA=$RAILWAY_GIT_COMMIT_SHA
ENV SOURCE_SHA=$SOURCE_SHA
RUN npm run build && node scripts/release-capabilities.mjs

# Production-only install for the runtime image: keeps it lean and avoids
# shipping the Astro/Vite/React build tooling. It runs here, where npm is
# still present, because the runtime stage removes npm.
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM base AS runtime
WORKDIR /app

COPY package.json package-lock.json* ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

# The runtime executes prebuilt JavaScript only (the start command is
# `node ./dist/server/entry.mjs`). Removing npm/npx drops the package
# manager's bundled dependencies, which carried most of the image's fixable
# advisories.
RUN rm -rf /usr/local/lib/node_modules/npm \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx

ARG RAILWAY_GIT_COMMIT_SHA
ARG SOURCE_SHA=$RAILWAY_GIT_COMMIT_SHA
ENV RELEASE_SOURCE_SHA=$SOURCE_SHA
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
# Public gateway hostnames resolve to IPv6 addresses too, but the container has
# no public IPv6 egress. Prefer IPv4 so Node does not spend its 250 ms
# happy-eyeballs attempt on an unreachable address before a fetch. Private
# networking (*.railway.internal) is IPv6-only and unaffected.
ENV NODE_OPTIONS=--dns-result-order=ipv4first
EXPOSE 8080

# The Astro Node adapter (standalone mode) emits a self-contained server
# at dist/server/entry.mjs that listens on $HOST:$PORT.
CMD ["node", "./dist/server/entry.mjs"]
