FROM n8nio/n8n:latest
USER root

# Copy pre-built plugin files (dist/ is committed to the repo)
COPY dist/            /opt/n8n-orimora/dist/
COPY nodes/           /opt/n8n-orimora/nodes/
COPY credentials/     /opt/n8n-orimora/credentials/
COPY package.json     /opt/n8n-orimora/package.json

# Let Node.js resolve n8n-workflow from n8n's own global node_modules
# rather than shipping a duplicate copy
ENV NODE_PATH=/usr/local/lib/node_modules

RUN chown -R node:node /opt/n8n-orimora

ENV N8N_CUSTOM_EXTENSIONS=/opt/n8n-orimora

USER node
