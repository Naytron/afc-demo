FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY src/afc-web-next/package.json src/afc-web-next/package.json
RUN npm ci --ignore-scripts
COPY src/afc-web-next src/afc-web-next
COPY scripts/prepare-next.mjs scripts/prepare-next.mjs
COPY src/afc-web/wwwroot/css src/afc-web/wwwroot/css
ARG SOURCE_REVISION=local
RUN node -e 'const value=process.argv[1]; if(value!=="local"&&!/^[a-f0-9]{40}$/.test(value))process.exit(1); require("fs").writeFileSync("src/afc-web-next/revision.json",JSON.stringify({commit:value}));' "$SOURCE_REVISION"
ENV SOURCE_REVISION=$SOURCE_REVISION
RUN npm run build:next

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=8080
COPY --from=build --chown=node:node /app/src/afc-web-next/.next/standalone ./
COPY --from=build --chown=node:node /app/src/afc-web-next/.next/static ./src/afc-web-next/.next/static
COPY --from=build --chown=node:node /app/src/afc-web-next/public ./src/afc-web-next/public
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e 'fetch("http://127.0.0.1:8080/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "src/afc-web-next/server.js"]
