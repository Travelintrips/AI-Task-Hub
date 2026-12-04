FROM node:24-bookworm-slim AS build

WORKDIR /workspace
ENV CI=true

RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workspace/ai-task-center run build
RUN pnpm --filter @workspace/api-server run build
RUN pnpm --filter @workspace/api-server deploy --legacy --prod /runtime/artifacts/api-server \
    && mkdir -p /runtime/artifacts/ai-task-center \
    && cp -R artifacts/api-server/dist /runtime/artifacts/api-server/dist \
    && cp -R artifacts/ai-task-center/dist /runtime/artifacts/ai-task-center/dist

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=8080 \
    SUPABASE_DB_CA_CERT_PATH=/app/certs/supabase-prod-ca-2021.crt

WORKDIR /app

# Worker-thread entrypoints generated during the build resolve under /workspace.
# Preserve the build-time absolute path without copying the runtime twice.
RUN ln -s /app /workspace

COPY --from=build --chown=node:node /runtime/ /app/
COPY --chown=node:node certs/supabase-prod-ca-2021.crt /app/certs/supabase-prod-ca-2021.crt
ARG AI_TASK_DEV_BUILD_SHA
RUN if [ -n "$AI_TASK_DEV_BUILD_SHA" ]; then \
      printf '%s' "$AI_TASK_DEV_BUILD_SHA" | grep -Eq '^[a-f0-9]{40}$' \
      && printf '%s\n' "$AI_TASK_DEV_BUILD_SHA" > /app/artifacts/api-server/dist/build-sha \
      && chmod 0444 /app/artifacts/api-server/dist/build-sha; \
    fi


USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||'8080')+'/api/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
