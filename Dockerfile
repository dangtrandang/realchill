FROM node:24-slim AS server-builder
WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
RUN npm ci || npm install
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

FROM node:24-slim AS web-builder
WORKDIR /app/web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/tsconfig.json web/vite.config.ts web/index.html ./
COPY web/public ./public
COPY web/src ./src
RUN npm run build

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/app/data/game.db
ENV CONTENT_DIR=/app/content/world
ENV DISPLAY_TZ=Asia/Ho_Chi_Minh

COPY server/package.json server/package-lock.json* ./server/
RUN cd /app/server && (npm ci --omit=dev || npm install --omit=dev)
COPY --from=server-builder /app/server/dist /app/server/dist
COPY --from=web-builder /app/web/dist /app/web/dist
COPY content /app/content

RUN mkdir -p /app/data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/dist/index.js"]
