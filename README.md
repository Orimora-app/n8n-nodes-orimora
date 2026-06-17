# n8n-nodes-orimora

Official n8n community node for [Orimora](https://orimora.com) – the open-source team knowledge base.

## Features

- **Orimora Trigger**: Start an n8n workflow whenever a document, collection or notification changes in Orimora. Automatically registers and deregisters the webhook when you activate/deactivate the workflow. Deliveries are verified against the `X-Orimora-Signature` HMAC (with replay protection) so only events from your instance run the workflow.
- **Orimora Action**: Read and write documents, collections and tags from any workflow step.

### Supported Events (Trigger)

| Event                  | Description                        |
| ---------------------- | ---------------------------------- |
| `document.created`     | A document was created             |
| `document.updated`     | A document was edited              |
| `document.deleted`     | A document was moved to trash      |
| `document.published`   | A document was published           |
| `collection.created`   | A collection was created           |
| `collection.updated`   | A collection was updated           |
| `collection.deleted`   | A collection was deleted           |
| `notification.created` | An in-app notification was created |

### Supported Operations (Action)

**Document**

- Get, Get Many, Create, Update, Delete, Restore
- _Get Many_ filters: collection, parent document, title, status, tags (multi-tag AND), trash, and `updatedSince` for incremental sync, plus Markdown/JSON output and "Return All" pagination.
- _Create / Update_ accept a Markdown body, tags, parent document and publish state.

**Collection**

- Get, Get Many, Create, Export (Markdown or HTML ZIP → binary output)

**Tag**

- Get Many, Create

## Installation

In your n8n instance, go to **Settings → Community Nodes** and install `n8n-nodes-orimora`.

## Authentication

1. In Orimora, go to **Settings → Developers → API Keys** and create a key with `read` + `write` scopes.
2. In n8n, create an **Orimora API** credential with your API key and your Orimora base URL.

## Development

```bash
npm install
npm run build
npm run dev   # watch mode
```

## License

MIT
