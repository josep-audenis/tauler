# Tauler gateway image.
#   docker build -f docker/gateway.Dockerfile -t tauler-gateway .
#   docker run -p 4280:4280 -v ./gateway.json:/etc/tauler/gateway.json:ro -e PG_URL=... tauler-gateway
# Listens on 4280 (change EXPOSE and HEALTHCHECK if your config uses another port).
# The config must listen on 0.0.0.0 and therefore needs auth.tokens (auth "none" is loopback-only).

FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
# apps/gateway-image: the gateway plus both database adapters (optional peers of the gateway).
COPY apps/gateway-image ./apps/gateway-image
RUN pnpm install --frozen-lockfile --filter "@tauler/gateway-image..." \
 && pnpm --filter "@tauler/gateway-image..." build \
 && pnpm --filter @tauler/gateway-image deploy --prod --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=root:root /out ./
USER node
EXPOSE 4280
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:4280/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["node", "node_modules/@tauler/gateway/dist/cli.js"]
CMD ["--config", "/etc/tauler/gateway.json"]
