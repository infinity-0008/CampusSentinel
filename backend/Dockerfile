FROM node:22-alpine AS build
WORKDIR /app
COPY package.json tsconfig.json test.mjs policy.test.mjs ./
RUN npm install --no-audit --no-fund
COPY src ./src
RUN npm test && npm prune --omit=dev
FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json .
USER node
CMD ["node", "dist/server.js"]
