FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.14.0 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/policies/package.json packages/policies/
COPY packages/database/package.json packages/database/
COPY packages/commerce/package.json packages/commerce/
COPY packages/mcp/package.json packages/mcp/
COPY packages/agent/package.json packages/agent/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S twiggy && adduser -S twiggy -G twiggy

COPY --from=builder --chown=twiggy:twiggy /app/package.json ./
COPY --from=builder --chown=twiggy:twiggy /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=twiggy:twiggy /app/node_modules ./node_modules
COPY --from=builder --chown=twiggy:twiggy /app/data ./data
COPY --from=builder --chown=twiggy:twiggy /app/packages ./packages
COPY --from=builder --chown=twiggy:twiggy /app/apps/server/package.json ./apps/server/
COPY --from=builder --chown=twiggy:twiggy /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=builder --chown=twiggy:twiggy /app/apps/server/dist ./apps/server/dist
COPY --from=builder --chown=twiggy:twiggy /app/apps/web/dist ./apps/web/dist

USER twiggy
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3001}/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
