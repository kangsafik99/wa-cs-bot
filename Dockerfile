# Image untuk Easypanel. Baileys tidak butuh Chromium.
# Multi-stage: (1) build dashboard React di web/, (2) runtime backend + web/dist.
# Node 26 = LTS terbaru (Des 2026). better-sqlite3 memakai binary prebuilt, jadi tidak perlu build tools.

# ---------- tahap 1: build dashboard ----------
FROM node:26-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---------- tahap 2: runtime ----------
FROM node:26-slim

ENV NODE_ENV=production \
    TZ=Asia/Jakarta \
    PORT=3000

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY --from=web /web/dist ./web/dist

# data/ (DB, sesi WA, upload) wajib di-mount sebagai volume persisten.
# Proses tetap jalan sebagai root karena volume Easypanel biasanya dimiliki root,
# sehingga user non-root tidak bisa menulis ke /app/data.
RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# node langsung (bukan npm) agar SIGTERM sampai ke aplikasi untuk shutdown rapi.
CMD ["node", "src/index.js"]
