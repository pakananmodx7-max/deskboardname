# class-n-hermes-worker — Phase 6B.3. NOT installed anywhere; built and checked locally only.
#
# Runs NEXT TO the Hermes container, never inside it:
#   • its own image, its own non-root user, its own secret (the worker token,
#     mounted read-only at run time — never baked into the image);
#   • no package to install at run time (the worker has no dependencies);
#   • outbound HTTPS to the hermes-gateway Edge Function only;
#   • it reaches the Hermes API server through the Hermes container's own
#     loopback by sharing its network namespace (`--network container:<hermes>`),
#     so no Hermes port is published to the host or the internet.
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production HERMES_WORKER_STATE_DIR=/run/hermes-worker
WORKDIR /app
COPY --from=build /src/dist ./dist
COPY package.json ./
RUN useradd --system --uid 10010 --home-dir /nonexistent --shell /usr/sbin/nologin hermesworker
USER 10010
ENTRYPOINT ["node", "/app/dist/index.js"]
CMD ["run"]
