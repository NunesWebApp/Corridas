# =============================================================================
# Stage 1: Frontend Vite Build (React + TypeScript + Tailwind + PWA assets)
# =============================================================================
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json .npmrc* ./
RUN npm install --no-audit --no-fund

COPY . .

ARG VITE_GA_MEASUREMENT_ID=""
ENV VITE_GA_MEASUREMENT_ID=${VITE_GA_MEASUREMENT_ID}

RUN npm run build

# =============================================================================
# Stage 2: Production-only Node dependencies
# =============================================================================
FROM node:20-alpine AS prod-deps

WORKDIR /app

COPY package.json .npmrc* ./
RUN npm install --omit=dev --no-audit --no-fund

# =============================================================================
# Stage 3: Minimal Production Runner for Google Cloud Run
# =============================================================================
FROM node:20-alpine AS runner

ENV NODE_ENV=production
ENV PORT=8080

WORKDIR /app

# Copy production node_modules (includes express, pg, drizzle-orm, @google/genai, tsx)
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules

# Copy built frontend static assets (dist/ includes PWA sw.js, manifest, icons)
COPY --from=builder --chown=node:node /app/dist ./dist

# Copy server runtime files and shared server modules
COPY --chown=node:node package.json tsconfig.json firebase-applet-config.json server.ts ./
COPY --chown=node:node server ./server
COPY --chown=node:node src/db ./src/db
COPY --chown=node:node src/lib ./src/lib
COPY --chown=node:node src/middleware ./src/middleware
COPY --chown=node:node src/utils ./src/utils

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

# Execute tsx directly so Cloud Run SIGTERM signals reach Node immediately
CMD ["./node_modules/.bin/tsx", "server.ts"]
