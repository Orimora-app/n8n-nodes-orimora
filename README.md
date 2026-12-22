# n8n-nodes-orimora

An [n8n](https://n8n.io) community node for [Orimora](https://orimora.com), the open-source, self-hosted team knowledge base. It starts workflows when content changes in Orimora and reads and writes documents, collections and tags.

## Requirements

- **Your own Orimora instance.** Orimora is self-hosted and there is no shared public service this node could connect to. You need the address of an instance you run or have an account on — see the [installation guide](https://docs.orimora.com/guides/installation/).
- **An API key** from that instance (see [Authentication](#authentication)).
- **A self-hosted n8n** with community nodes enabled. For the trigger, Orimora must be able to reach your n8n webhook URL.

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

In your n8n instance, go to **Settings → Community Nodes**, choose **Install** and enter `n8n-nodes-orimora`. The n8n documentation describes the steps in [Install community nodes](https://docs.n8n.io/integrations/community-nodes/installation/).

## Authentication

1. In Orimora, go to **Settings → Developers → API Keys** and create a key. The key is shown once.
    - `read` is enough to fetch documents, collections and tags.
    - `write` is needed to create, update, delete or restore content, and for the trigger.
    - For the **Orimora Trigger**, the member who owns the key also needs the permission to manage webhooks, because the trigger registers a webhook on activation.
2. In n8n, create an **Orimora API** credential:
    - **API Key** — the key from step 1.
    - **Base URL** — the address of your Orimora instance including the protocol, for example `https://wiki.example.com`. There is no default.
3. Save the credential. n8n tests it against `GET /api/v1/me` on your instance.

A key reaches only what its owner can access in Orimora. Details: [REST API overview → Authentication](https://docs.orimora.com/guides/api-overview/#authentication).

## Example workflow

This workflow starts whenever a document is published and loads the full document, ready to be passed on to a chat message, a static-site build or an archive.

1. **Orimora Trigger** — Events: `Document Published`.
2. **Orimora** — Resource: `Document`, Operation: `Get`, Document ID: `{{ $json.payload.id }}`.

To try it, copy the JSON below, paste it onto an empty n8n canvas and select your Orimora API credential in both nodes.

```json
{
	"name": "Orimora: load a document when it is published",
	"nodes": [
		{
			"parameters": {
				"events": ["document.published"]
			},
			"name": "Orimora Trigger",
			"type": "n8n-nodes-orimora.orimoraTrigger",
			"typeVersion": 1,
			"position": [0, 0]
		},
		{
			"parameters": {
				"resource": "document",
				"operation": "get",
				"documentId": "={{ $json.payload.id }}"
			},
			"name": "Get published document",
			"type": "n8n-nodes-orimora.orimora",
			"typeVersion": 1,
			"position": [220, 0]
		}
	],
	"connections": {
		"Orimora Trigger": {
			"main": [[{ "node": "Get published document", "type": "main", "index": 0 }]]
		}
	}
}
```

The trigger passes on the delivery exactly as Orimora sends it:

```json
{
	"id": "delivery-uuid",
	"createdAt": "2026-05-22T10:00:00.000Z",
	"event": "document.published",
	"payload": { "id": "document-uuid", "model": {} }
}
```

More background: [n8n guide](https://docs.orimora.com/guides/n8n/) and [Webhooks](https://docs.orimora.com/guides/webhooks/) in the Orimora documentation.

## Development

```bash
npm install
npm run lint
npm run build # compiles to dist/ and copies the icon and codex files
npm run dev   # watch mode (TypeScript only)
```

To try the node in a local n8n, `docker compose up --build` builds the node from source and starts n8n with it preinstalled. The Compose file publishes no port; add a `ports` mapping for `5678` or put a reverse proxy in front of it.

Releases are published to npm by the `Publish to npm` GitHub Actions workflow when a `v<version>` tag is pushed.

## Contributing

Contributions are welcome. Please read the
[contributing guide](https://github.com/Orimora-app/.github/blob/main/CONTRIBUTING.md)
first: open an issue before larger changes, target the `dev` branch and sign off
your commits (`git commit -s`). Security issues are reported privately, see the
[security policy](https://github.com/Orimora-app/.github/blob/main/SECURITY.md).

## License

MIT
