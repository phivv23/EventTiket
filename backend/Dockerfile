# Stage 1: Build & Dependencies
FROM node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS builder
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci

# Stage 2: Production Runtime
FROM node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS runner
WORKDIR /app/backend
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --only=production

COPY backend/src/ ./src/
COPY database/ ./database/

# Create non-root user and logs dir
RUN mkdir -p logs && chown -R node:node /app/backend
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:5000/live || exit 1

CMD ["node", "src/server.js"]
