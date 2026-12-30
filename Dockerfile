FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p public && npm run build

FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts
# The intent-training cron runs `npm run train:intent` from this same image, so the sources it
# compiles have to be here too (scripts/ entry point, its src/lib imports, the train tsconfig).
COPY --from=builder /app/tsconfig.json /app/tsconfig.train.json ./
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src ./src
RUN mkdir -p /data && chown -R node:node /data .next
# The app never needs root at runtime; run it as the unprivileged user the base image ships.
USER node
ENV DATABASE_PATH=/data/dropship.db
EXPOSE 3000
CMD ["npm", "run", "start"]
