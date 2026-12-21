# Development image for the Medusa backend and the Next.js storefront (docker-compose.dev.yml).
# Not used in production. Runs as the image's non-root "node" user (uid 1000).
FROM node:22.24.0-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400

# pnpm at the exact version in package.json "packageManager"
RUN npm install -g pnpm@10.28.0 && npm cache clean --force

# Folders that live in named volumes (dependencies and build output) must exist and belong to "node" here,
# so Docker copies that ownership into each new volume and the non-root user can write to it.
RUN mkdir -p \
      /app/node_modules \
      /app/apps/backend/node_modules /app/apps/backend/.medusa /app/apps/backend/static \
      /app/apps/storefront/node_modules /app/apps/storefront/.next \
      /app/packages/shared/node_modules /app/apps/coming-soon/node_modules \
  && chown -R node:node /app

USER node
WORKDIR /app
# Keep pnpm's package store in the same volume as node_modules, so pnpm can hard-link instead of copying.
ENV npm_config_store_dir=/app/node_modules/.pnpm-store \
    MEDUSA_DISABLE_TELEMETRY=true \
    NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1
