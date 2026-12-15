# Local test image: n8n with this node preinstalled as a custom extension.
# dist/ is not committed, so the first stage compiles the node from source.
FROM node:22-alpine AS build
WORKDIR /build

COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts

COPY scripts/ scripts/
COPY nodes/ nodes/
COPY credentials/ credentials/
RUN npm run build

FROM n8nio/n8n:latest
USER root

COPY --from=build /build/dist/ /opt/n8n-orimora/dist/
COPY package.json /opt/n8n-orimora/package.json

# Let Node.js resolve n8n-workflow from n8n's own dependencies rather than
# shipping a duplicate copy. The image keeps them below the n8n package, not
# in the global node_modules folder.
ENV NODE_PATH=/usr/local/lib/node_modules/n8n/node_modules

RUN chown -R node:node /opt/n8n-orimora

ENV N8N_CUSTOM_EXTENSIONS=/opt/n8n-orimora

USER node
