# Production image for the Muzmesh frontend (build context: workspace/frontend). The upstream Dockerfile
# is left alone; this one adds the same-origin + Cloudflare Access settings the team deployment needs.
FROM node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_API_URL=/wsapi
ARG NEXT_PUBLIC_DIRECT_API_BASE=same-origin
ARG NEXT_PUBLIC_CF_ACCESS=1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL NEXT_PUBLIC_DIRECT_API_BASE=$NEXT_PUBLIC_DIRECT_API_BASE NEXT_PUBLIC_CF_ACCESS=$NEXT_PUBLIC_CF_ACCESS NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
