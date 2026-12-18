FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY next.config.ts tsconfig.json ./
COPY public ./public
COPY src ./src
COPY scripts ./scripts
COPY deploy/start.ts ./deploy/start.ts
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
RUN case "$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY" in pk_live_?*) ;; *) exit 1 ;; esac \
    && printf '%s\n' "$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY" > .release-clerk-key \
    && npm run build

FROM node:24-bookworm-slim
WORKDIR /app
ARG RELEASE_COMMIT
LABEL org.opencontainers.image.revision=$RELEASE_COMMIT
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 FAMILY_DEPLOYMENT=production
COPY --from=build --chown=node:node /app ./
USER node
CMD ["./node_modules/.bin/tsx", "deploy/start.ts"]
