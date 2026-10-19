# syntax=docker/dockerfile:1

FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Public NEXT_PUBLIC_* values are baked at build time.
ARG NEXT_PUBLIC_SITE_URL=https://creekstream.live
ARG NEXT_PUBLIC_X_EMBED_URL=
ARG NEXT_PUBLIC_YOUTUBE_LIVE_ID=
ARG NEXT_PUBLIC_RUMBLE_EMBED_ID=
ARG NEXT_PUBLIC_GSC_VERIFICATION=
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID=

ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_X_EMBED_URL=$NEXT_PUBLIC_X_EMBED_URL \
    NEXT_PUBLIC_YOUTUBE_LIVE_ID=$NEXT_PUBLIC_YOUTUBE_LIVE_ID \
    NEXT_PUBLIC_RUMBLE_EMBED_ID=$NEXT_PUBLIC_RUMBLE_EMBED_ID \
    NEXT_PUBLIC_GSC_VERIFICATION=$NEXT_PUBLIC_GSC_VERIFICATION \
    NEXT_PUBLIC_GA_MEASUREMENT_ID=$NEXT_PUBLIC_GA_MEASUREMENT_ID \
    NEXT_TELEMETRY_DISABLED=1

RUN npm run build

FROM node:22.24.0-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
