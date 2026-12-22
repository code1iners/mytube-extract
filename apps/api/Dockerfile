ARG NODE_IMAGE=node:22.22.3-bookworm-slim

FROM ${NODE_IMAGE} AS build

ENV COREPACK_HOME=/usr/local/share/corepack
# youtube-dl-exec의 설치 스크립트는 GitHub API를 호출해 호출 한도에 걸리면 빌드가 실패한다.
ENV YOUTUBE_DL_SKIP_DOWNLOAD=true

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates python3 && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

RUN mkdir -p ${COREPACK_HOME} && \
    corepack enable && \
    corepack prepare pnpm@11.0.8 --activate && \
    chmod -R a+rX ${COREPACK_HOME}

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/chrome-extension/package.json ./apps/chrome-extension/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/media-downloader/package.json ./packages/media-downloader/package.json
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY . .
RUN pnpm rebuild --pending
RUN pnpm --filter @mytube-extract/db run build
RUN pnpm --filter api run build && test -f apps/api/dist/main.js
RUN pnpm --filter api deploy --prod --legacy /prod/api

FROM ${NODE_IMAGE} AS production

ENV COREPACK_HOME=/usr/local/share/corepack

ENV NODE_ENV=production
ENV PORT=5011
ENV EXPECTED_NODE_MAJOR=22

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN mkdir -p ${COREPACK_HOME} && \
    corepack enable && \
    corepack prepare pnpm@11.0.8 --activate && \
    chmod -R a+rX ${COREPACK_HOME}

COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node --from=build /prod/api ./apps/api

USER node

EXPOSE 5011

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node", "-e", "const port = process.env.PORT || 5011; fetch('http://127.0.0.1:' + port + '/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1));"]

CMD ["node", "apps/api/dist/main"]
