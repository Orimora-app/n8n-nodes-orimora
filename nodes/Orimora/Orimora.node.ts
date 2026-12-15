import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IDataObject,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	INodePropertyOptions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Page size used when paginating "Return All" list requests. */
const PAGE_SIZE = 100;

async function orimoraRequest(
	ctx: IExecuteFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: Record<string, string | number | boolean | string[]>
): Promise<IDataObject> {
	const credentials = await ctx.getCredentials('orimoraApi');
	const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

	const url = new URL(`${baseUrl}${path}`);
	if (qs) {
		for (const [key, value] of Object.entries(qs)) {
			if (value === undefined || value === '') continue;
			// Repeatable params (e.g. ?tag=a&tag=b) — the v1 API collects these
			// with searchParams.getAll for multi-value AND filters.
			if (Array.isArray(value)) {
				for (const v of value) {
					if (v !== undefined && v !== '') url.searchParams.append(key, String(v));
				}
			} else {
				url.searchParams.set(key, String(value));
			}
		}
	}

	return ctx.helpers.httpRequest({
		method,
		url: url.toString(),
		headers: {
			Authorization: `Bearer ${credentials.apiKey}`,
			'Content-Type': 'application/json',
		},
		...(body !== undefined ? { body: JSON.stringify(body) } : {}),
	}) as Promise<IDataObject>;
}

/** Wraps one-or-many plain objects as n8n execution items. */
function toItems(data: IDataObject | IDataObject[], itemIndex: number): INodeExecutionData[] {
	const arr = Array.isArray(data) ? data : [data];
	return arr.map((json) => ({ json, pairedItem: { item: itemIndex } }));
}

// ── Node definition ───────────────────────────────────────────────────────────

export class Orimora implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Orimora',
		name: 'orimora',
		icon: 'file:orimora.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Interact with documents, collections and tags in Orimora',
		defaults: { name: 'Orimora' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'orimoraApi', required: true }],
		properties: [
			// ── Resource ────────────────────────────────────────────────────────
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Document', value: 'document' },
					{ name: 'Collection', value: 'collection' },
					{ name: 'Tag', value: 'tag' },
				],
				default: 'document',
			},

			// ── Document operations ─────────────────────────────────────────────
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['document'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a document',
						description: 'Create a new document in a collection',
					},
					{
						name: 'Delete',
						value: 'delete',
						action: 'Delete a document',
						description: 'Move a document to the trash',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a document',
						description: 'Retrieve a document by ID',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many documents',
						description: 'List documents with optional filters',
					},
					{
						name: 'Restore',
						value: 'restore',
						action: 'Restore a document',
						description: 'Restore a soft-deleted document from the trash',
					},
					{
						name: 'Update',
						value: 'update',
						action: 'Update a document',
						description: 'Update a document title, content, tags or publish state',
					},
				],
				default: 'get',
			},

			// ── Collection operations ───────────────────────────────────────────
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['collection'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a collection',
						description: 'Create a new collection',
					},
					{
						name: 'Export',
						value: 'export',
						action: 'Export a collection',
						description: 'Download a collection as a ZIP archive (Markdown or HTML)',
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a collection',
						description: 'Retrieve a collection by ID',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many collections',
						description: 'List many accessible collections',
					},
				],
				default: 'getAll',
			},

			// ── Tag operations ──────────────────────────────────────────────────
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['tag'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a tag',
						description: 'Create a tag (or reuse an existing one by name)',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many tags',
						description: 'List many visible tags',
					},
				],
				default: 'getAll',
			},

			// ── Shared: Document ID ─────────────────────────────────────────────
			{
				displayName: 'Document ID',
				name: 'documentId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['document'],
						operation: ['get', 'update', 'delete', 'restore'],
					},
				},
				description: 'UUID of the document',
			},

			// ── Document: Create fields ─────────────────────────────────────────
			{
				displayName: 'Collection Name or ID',
				name: 'collectionId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getCollections' },
				required: true,
				default: '',
				displayOptions: {
					show: { resource: ['document'], operation: ['create'] },
				},
				description:
					'The collection where the document will be created. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
				displayOptions: {
					show: { resource: ['document'], operation: ['create', 'update'] },
				},
				description: 'Document title',
			},
			{
				displayName: 'Content (Markdown)',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 8 },
				default: '',
				displayOptions: {
					show: { resource: ['document'], operation: ['create', 'update'] },
				},
				description: 'Document body in Markdown format',
			},
			{
				displayName: 'Parent Document ID',
				name: 'parentDocumentId',
				type: 'string',
				default: '',
				displayOptions: {
					show: { resource: ['document'], operation: ['create'] },
				},
				description: 'Optional UUID of a parent document to nest this one under',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Tag' },
				default: [],
				displayOptions: {
					show: { resource: ['document'], operation: ['create', 'update'] },
				},
				description:
					'Flat tag names to set on the document (created or reused by name). On update, replaces the unrestricted tags; leave empty to leave tags untouched.',
			},
			{
				displayName: 'Publish Immediately',
				name: 'publish',
				type: 'boolean',
				default: false,
				displayOptions: {
					show: { resource: ['document'], operation: ['create'] },
				},
				description: 'Whether to publish the document right after creation',
			},

			// ── Document: Update-only field ─────────────────────────────────────
			{
				displayName: 'Published',
				name: 'published',
				type: 'boolean',
				default: true,
				displayOptions: {
					show: { resource: ['document'], operation: ['update'] },
				},
				description: 'Whether to publish or unpublish the document',
			},

			// ── Document: getAll — pagination ───────────────────────────────────
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				displayOptions: {
					show: { resource: ['document'], operation: ['getAll'] },
				},
				description: 'Whether to return all results or only up to a given limit',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100 },
				default: 50,
				displayOptions: {
					show: { resource: ['document'], operation: ['getAll'], returnAll: [false] },
				},
				description: 'Max number of results to return',
			},

			// ── Document: getAll — filters ──────────────────────────────────────
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: {
					show: { resource: ['document'], operation: ['getAll'] },
				},
				options: [
					{
						displayName: 'Collection Name or ID',
						name: 'collectionId',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getCollections' },
						default: '',
						description:
							'Return only documents from this collection. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'In Trash',
						name: 'deleted',
						type: 'boolean',
						default: false,
						description:
							'Whether to list soft-deleted documents (the trash) instead of active ones',
					},
					{
						displayName: 'Parent Document ID',
						name: 'parentDocumentId',
						type: 'string',
						default: '',
						description: 'Return only the direct children of this document',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'options',
						options: [
							{ name: 'All', value: '' },
							{ name: 'Published', value: 'published' },
							{ name: 'Draft', value: 'draft' },
						],
						default: '',
						description: 'Filter by publish status',
					},
					{
						displayName: 'Tags',
						name: 'tag',
						type: 'string',
						typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Tag' },
						default: [],
						description:
							'Return only documents carrying ALL of these tags (by name, case-insensitive)',
					},
					{
						displayName: 'Title',
						name: 'title',
						type: 'string',
						default: '',
						description: 'Exact title match (case-insensitive) — for targeted lookups',
					},
					{
						displayName: 'Updated Since',
						name: 'updatedSince',
						type: 'dateTime',
						default: '',
						description:
							'Incremental sync: return only documents updated after this timestamp. Disables exact-count pagination.',
					},
				],
			},
			{
				displayName: 'Return Format',
				name: 'format',
				type: 'options',
				options: [
					{ name: 'JSON (TipTap)', value: '' },
					{ name: 'Markdown', value: 'markdown' },
				],
				default: '',
				displayOptions: {
					show: { resource: ['document'], operation: ['getAll'] },
				},
				description: 'Return document body as Markdown or raw TipTap JSON',
			},

			// ── Collection: Get ─────────────────────────────────────────────────
			{
				displayName: 'Collection Name or ID',
				name: 'collectionIdSingle',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getCollections' },
				required: true,
				default: '',
				displayOptions: {
					show: { resource: ['collection'], operation: ['get', 'export'] },
				},
				description:
					'The collection to retrieve. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},

			// ── Collection: Export ──────────────────────────────────────────────
			{
				displayName: 'Export Format',
				name: 'exportFormat',
				type: 'options',
				options: [
					{ name: 'Markdown (ZIP)', value: 'zip' },
					{ name: 'HTML (ZIP)', value: 'html' },
				],
				default: 'zip',
				displayOptions: {
					show: { resource: ['collection'], operation: ['export'] },
				},
				description: 'Archive format for the exported collection',
			},
			{
				displayName: 'Put Output File in Field',
				name: 'binaryProperty',
				type: 'string',
				required: true,
				default: 'data',
				displayOptions: {
					show: { resource: ['collection'], operation: ['export'] },
				},
				description: 'The name of the output binary field to store the ZIP archive in',
			},

			// ── Collection: Create ──────────────────────────────────────────────
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: { resource: ['collection'], operation: ['create'] },
				},
				description: 'Name for the new collection',
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				displayOptions: {
					show: { resource: ['collection'], operation: ['create'] },
				},
				description: 'Optional description for the new collection',
			},
			{
				displayName: 'Icon',
				name: 'icon',
				type: 'string',
				default: '',
				displayOptions: {
					show: { resource: ['collection'], operation: ['create'] },
				},
				description: 'Emoji or icon identifier for the collection',
			},
			{
				displayName: 'Color',
				name: 'color',
				type: 'color',
				default: '',
				displayOptions: {
					show: { resource: ['collection'], operation: ['create'] },
				},
				description: 'Optional UI color for the collection',
			},

			// ── Tag: Create ─────────────────────────────────────────────────────
			{
				displayName: 'Name',
				name: 'tagName',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: { resource: ['tag'], operation: ['create'] },
				},
				description: 'Name of the tag (created or reused by normalized name)',
			},
			{
				displayName: 'Color',
				name: 'tagColor',
				type: 'color',
				default: '',
				displayOptions: {
					show: { resource: ['tag'], operation: ['create'] },
				},
				description: 'Optional UI color (#rrggbb) for the tag',
			},
		],
	};

	methods = {
		loadOptions: {
			async getCollections(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = await orimoraRequest(this, 'GET', '/api/v1/collections');
				const collections =
					(response as { data: Array<{ id: string; name: string }> }).data ?? [];
				return collections.map((c) => ({ name: c.name, value: c.id }));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;

			try {
				let result: INodeExecutionData[];

				if (resource === 'document') {
					result = await executeDocumentOperation(this, i, operation);
				} else if (resource === 'collection') {
					result = await executeCollectionOperation(this, i, operation);
				} else if (resource === 'tag') {
					result = await executeTagOperation(this, i, operation);
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown resource: ${resource}`, {
						itemIndex: i,
					});
				}

				returnData.push(...result);
			} catch (err) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: err instanceof Error ? err.message : String(err) },
						pairedItem: { item: i },
					});
				} else {
					throw err;
				}
			}
		}

		return [returnData];
	}
}

// ── Document operations ───────────────────────────────────────────────────────

async function executeDocumentOperation(
	ctx: IExecuteFunctions,
	i: number,
	operation: string
): Promise<INodeExecutionData[]> {
	switch (operation) {
		case 'get': {
			const id = ctx.getNodeParameter('documentId', i) as string;
			const res = await orimoraRequest(ctx, 'GET', `/api/v1/documents/${id}`);
			return toItems((res as { data: IDataObject }).data, i);
		}

		case 'getAll':
			return getAllDocuments(ctx, i);

		case 'create': {
			const collectionId = ctx.getNodeParameter('collectionId', i) as string;
			const title = ctx.getNodeParameter('title', i, '') as string;
			const text = ctx.getNodeParameter('text', i, '') as string;
			const parentDocumentId = ctx.getNodeParameter('parentDocumentId', i, '') as string;
			const tags = ctx.getNodeParameter('tags', i, []) as string[];
			const publish = ctx.getNodeParameter('publish', i, false) as boolean;

			const body: IDataObject = { collectionId };
			if (title) body.title = title;
			if (text) body.text = text;
			if (parentDocumentId) body.parentDocumentId = parentDocumentId;
			if (tags.length > 0) body.tags = tags;
			if (publish) body.publish = true;

			const res = await orimoraRequest(ctx, 'POST', '/api/v1/documents', body);
			return toItems((res as { data: IDataObject }).data, i);
		}

		case 'update': {
			const id = ctx.getNodeParameter('documentId', i) as string;
			const title = ctx.getNodeParameter('title', i, '') as string;
			const text = ctx.getNodeParameter('text', i, '') as string;
			const published = ctx.getNodeParameter('published', i) as boolean;
			const tags = ctx.getNodeParameter('tags', i, []) as string[];

			const body: IDataObject = { published };
			if (title) body.title = title;
			if (text) body.text = text;
			// Empty array would clear all tags; only send when the user added some
			// (matches the API's "omit to leave untouched" semantics).
			if (tags.length > 0) body.tags = tags;

			const res = await orimoraRequest(ctx, 'PATCH', `/api/v1/documents/${id}`, body);
			return toItems((res as { data: IDataObject }).data, i);
		}

		case 'restore': {
			const id = ctx.getNodeParameter('documentId', i) as string;
			const res = await orimoraRequest(ctx, 'POST', `/api/v1/documents/${id}/restore`);
			return toItems((res as { data: IDataObject }).data, i);
		}

		case 'delete': {
			const id = ctx.getNodeParameter('documentId', i) as string;
			await orimoraRequest(ctx, 'DELETE', `/api/v1/documents/${id}`);
			return toItems({ id, deleted: true }, i);
		}

		default:
			throw new NodeOperationError(ctx.getNode(), `Unknown document operation: ${operation}`);
	}
}

/** Builds the shared query string for document listing from the Filters collection. */
function buildDocumentListQuery(
	ctx: IExecuteFunctions,
	i: number
): Record<string, string | number | boolean | string[]> {
	const filters = ctx.getNodeParameter('filters', i, {}) as {
		collectionId?: string;
		parentDocumentId?: string;
		title?: string;
		status?: string;
		tag?: string[];
		deleted?: boolean;
		updatedSince?: string;
	};
	const format = ctx.getNodeParameter('format', i, '') as string;

	const qs: Record<string, string | number | boolean | string[]> = {};
	if (filters.collectionId) qs.collectionId = filters.collectionId;
	if (filters.parentDocumentId) qs.parentDocumentId = filters.parentDocumentId;
	if (filters.title) qs.title = filters.title;
	if (filters.status) qs.status = filters.status;
	if (filters.tag && filters.tag.length > 0) qs.tag = filters.tag;
	if (filters.deleted) qs.deleted = 'true';
	if (filters.updatedSince) qs.updatedSince = new Date(filters.updatedSince).toISOString();
	if (format) qs.format = format;
	return qs;
}

async function getAllDocuments(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const returnAll = ctx.getNodeParameter('returnAll', i, false) as boolean;
	const qs = buildDocumentListQuery(ctx, i);
	const incremental = qs.updatedSince !== undefined;

	if (!returnAll) {
		qs.limit = ctx.getNodeParameter('limit', i, 50) as number;
		const res = await orimoraRequest(ctx, 'GET', '/api/v1/documents', undefined, qs);
		return toItems((res as { data: IDataObject[] }).data ?? [], i);
	}

	// Return All. Incremental (updatedSince) mode returns no `total`, so we page
	// by short-batch detection instead of an exact count.
	const collected: IDataObject[] = [];
	let offset = 0;
	qs.limit = incremental ? 500 : PAGE_SIZE;

	for (;;) {
		const pageQs = { ...qs, offset };
		const res = (await orimoraRequest(ctx, 'GET', '/api/v1/documents', undefined, pageQs)) as {
			data?: IDataObject[];
			total?: number;
		};
		const batch = res.data ?? [];
		collected.push(...batch);

		const pageSize = qs.limit as number;
		const reachedTotal =
			typeof res.total === 'number' ? collected.length >= res.total : batch.length < pageSize;
		if (batch.length === 0 || reachedTotal) break;
		offset += pageSize;
	}

	return toItems(collected, i);
}

// ── Collection operations ─────────────────────────────────────────────────────

async function executeCollectionOperation(
	ctx: IExecuteFunctions,
	i: number,
	operation: string
): Promise<INodeExecutionData[]> {
	switch (operation) {
		case 'getAll': {
			const res = await orimoraRequest(ctx, 'GET', '/api/v1/collections');
			return toItems((res as { data: IDataObject[] }).data ?? [], i);
		}

		case 'get': {
			const id = ctx.getNodeParameter('collectionIdSingle', i) as string;
			// F-17-002: O(1) direct lookup via the v1 single-collection endpoint.
			// Server responds 404 for unknown IDs *and* for restricted-mode API keys
			// without access — both surface to the user as a NodeOperationError.
			try {
				const res = await orimoraRequest(
					ctx,
					'GET',
					`/api/v1/collections/${encodeURIComponent(id)}`
				);
				return toItems((res as { data: IDataObject }).data, i);
			} catch (err) {
				const status =
					(err as { statusCode?: number; httpCode?: number })?.statusCode ??
					(err as { httpCode?: number })?.httpCode;
				if (status === 404) {
					throw new NodeOperationError(ctx.getNode(), `Collection not found: ${id}`);
				}
				throw err;
			}
		}

		case 'export':
			return exportCollection(ctx, i);

		case 'create': {
			const name = ctx.getNodeParameter('name', i) as string;
			const description = ctx.getNodeParameter('description', i, '') as string;
			const icon = ctx.getNodeParameter('icon', i, '') as string;
			const color = ctx.getNodeParameter('color', i, '') as string;

			const body: IDataObject = { name };
			if (description) body.description = description;
			if (icon) body.icon = icon;
			if (color) body.color = color;

			const res = await orimoraRequest(ctx, 'POST', '/api/v1/collections', body);
			return toItems((res as { data: IDataObject }).data, i);
		}

		default:
			throw new NodeOperationError(
				ctx.getNode(),
				`Unknown collection operation: ${operation}`
			);
	}
}

async function exportCollection(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const id = ctx.getNodeParameter('collectionIdSingle', i) as string;
	const format = ctx.getNodeParameter('exportFormat', i, 'zip') as string;
	const binaryProperty = ctx.getNodeParameter('binaryProperty', i, 'data') as string;

	const credentials = await ctx.getCredentials('orimoraApi');
	const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');
	const url = new URL(`${baseUrl}/api/v1/collections.export`);
	url.searchParams.set('id', id);
	url.searchParams.set('format', format);

	const response = (await ctx.helpers.httpRequest({
		method: 'GET',
		url: url.toString(),
		headers: { Authorization: `Bearer ${credentials.apiKey}` },
		encoding: 'arraybuffer',
		returnFullResponse: true,
	})) as { body: Buffer | ArrayBuffer; headers: Record<string, string> };

	const buffer = Buffer.isBuffer(response.body)
		? response.body
		: Buffer.from(response.body as ArrayBuffer);

	// Prefer the server-provided filename; fall back to a stable default.
	const disposition = response.headers?.['content-disposition'] ?? '';
	const match = /filename="?([^"]+)"?/.exec(disposition);
	const fileName = match?.[1] ?? `collection-${id}.zip`;

	const binaryData = await ctx.helpers.prepareBinaryData(buffer, fileName, 'application/zip');
	return [
		{
			json: { id, format, fileName },
			binary: { [binaryProperty]: binaryData },
			pairedItem: { item: i },
		},
	];
}

// ── Tag operations ──────────────────────────────────────────────────────────

async function executeTagOperation(
	ctx: IExecuteFunctions,
	i: number,
	operation: string
): Promise<INodeExecutionData[]> {
	switch (operation) {
		case 'getAll': {
			const res = await orimoraRequest(ctx, 'GET', '/api/v1/tags');
			return toItems((res as { data: IDataObject[] }).data ?? [], i);
		}

		case 'create': {
			const name = ctx.getNodeParameter('tagName', i) as string;
			const color = ctx.getNodeParameter('tagColor', i, '') as string;

			const body: IDataObject = { name };
			if (color) body.color = color;

			const res = await orimoraRequest(ctx, 'POST', '/api/v1/tags', body);
			return toItems((res as { data: IDataObject }).data, i);
		}

		default:
			throw new NodeOperationError(ctx.getNode(), `Unknown tag operation: ${operation}`);
	}
}
