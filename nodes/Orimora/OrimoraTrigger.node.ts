import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	IDataObject,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

/** All event types exposed by the Orimora webhook system (see WEBHOOK_EVENTS server-side). */
const ORIMORA_EVENTS = [
	'document.created',
	'document.updated',
	'document.deleted',
	'document.published',
	'collection.created',
	'collection.updated',
	'collection.deleted',
	'notification.created',
] as const;

type OrimoraEvent = (typeof ORIMORA_EVENTS)[number];

/**
 * Reject deliveries whose signed timestamp is older than this (replay defense).
 * Generous enough to tolerate clock skew + delivery retries, tight enough that a
 * captured request can't be replayed indefinitely.
 */
const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export class OrimoraTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Orimora Trigger',
		name: 'orimoraTrigger',
		icon: 'file:orimora.svg',
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description:
			'Starts a workflow when Orimora emits an event (document or collection changes)',
		defaults: { name: 'Orimora Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'orimoraApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['document.created'],
				description: 'Which Orimora events should trigger this workflow',
				options: ORIMORA_EVENTS.map((e) => ({
					name: e
						.split('.')
						.map((p) => p.charAt(0).toUpperCase() + p.slice(1))
						.join(' '),
					value: e,
				})),
			},
			{
				displayName: 'Webhook Name',
				name: 'webhookName',
				type: 'string',
				default: 'n8n Workflow',
				description: 'Label shown in Orimora webhook settings for this registration',
			},
		],
	};

	webhookMethods = {
		default: {
			/** Checks whether the webhook is already registered in Orimora. */
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const webhookData = this.getWorkflowStaticData('node');
				if (!webhookData.webhookId) return false;

				const credentials = await this.getCredentials('orimoraApi');
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

				const response = await this.helpers.httpRequest({
					method: 'GET',
					url: `${baseUrl}/api/v1/webhooks`,
					headers: { Authorization: `Bearer ${credentials.apiKey}` },
				});

				const webhooks =
					(response as { data: Array<{ id: string; url: string }> }).data ?? [];
				return webhooks.some((wh) => wh.id === webhookData.webhookId);
			},

			/** Registers a new webhook in Orimora and stores its ID + secret. */
			async create(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				const events = this.getNodeParameter('events') as OrimoraEvent[];
				const webhookName = this.getNodeParameter('webhookName') as string;

				const credentials = await this.getCredentials('orimoraApi');
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

				const response = await this.helpers.httpRequest({
					method: 'POST',
					url: `${baseUrl}/api/webhooks.create`,
					headers: {
						Authorization: `Bearer ${credentials.apiKey}`,
						'Content-Type': 'application/json',
					},
					body: JSON.stringify({
						name: webhookName,
						url: webhookUrl,
						events,
					}),
				});

				const result = response as { data?: { id: string; secret: string } };
				if (!result.data?.id) {
					throw new NodeOperationError(
						this.getNode(),
						'Orimora did not return a webhook ID. Check your API key and permissions.'
					);
				}

				const webhookData = this.getWorkflowStaticData('node');
				webhookData.webhookId = result.data.id;
				webhookData.webhookSecret = result.data.secret;
				return true;
			},

			/** Deletes the webhook from Orimora when the workflow is deactivated. */
			async delete(this: IHookFunctions): Promise<boolean> {
				const webhookData = this.getWorkflowStaticData('node');
				if (!webhookData.webhookId) return true;

				const credentials = await this.getCredentials('orimoraApi');
				const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

				try {
					await this.helpers.httpRequest({
						method: 'POST',
						url: `${baseUrl}/api/webhooks.delete`,
						headers: {
							Authorization: `Bearer ${credentials.apiKey}`,
							'Content-Type': 'application/json',
						},
						body: JSON.stringify({ id: webhookData.webhookId }),
					});
				} catch {
					// Log but don't throw – the webhook may already be gone
				}

				delete webhookData.webhookId;
				delete webhookData.webhookSecret;
				return true;
			},
		},
	};

	/** Called by n8n when Orimora delivers an event to the registered URL. */
	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const webhookData = this.getWorkflowStaticData('node');
		const secret = webhookData.webhookSecret as string | undefined;

		if (secret && !verifyOrimoraSignature(req, secret)) {
			// Silently drop unverified deliveries — never run the workflow on a
			// request we can't prove came from our Orimora instance.
			return { noWebhookResponse: true };
		}

		const body = this.getBodyData() as IDataObject;
		return {
			workflowData: [this.helpers.returnJsonArray([body])],
		};
	}
}

/**
 * Verifies an Orimora webhook signature.
 *
 * Orimora signs each delivery with HMAC-SHA256 over `"<timestamp>.<rawBody>"`
 * and sends it in the `X-Orimora-Signature` header as `t=<unix_seconds>,v=<hex>`
 * (see `signPayload` in the server's webhooks service). We MUST hash the raw
 * request bytes — n8n's `getBodyData()` returns a parsed object whose
 * re-serialisation rarely matches the bytes that were signed. The raw body is
 * provided by the upstream Express middleware at `req.rawBody`.
 */
function verifyOrimoraSignature(
	req: { headers: Record<string, unknown>; rawBody?: Buffer },
	secret: string
): boolean {
	const header = req.headers['x-orimora-signature'];
	if (typeof header !== 'string') return false;

	let timestamp: string | undefined;
	let provided: string | undefined;
	for (const part of header.split(',')) {
		const [key, value] = part.split('=', 2);
		if (key === 't') timestamp = value;
		else if (key === 'v') provided = value;
	}
	if (!timestamp || !provided) return false;

	// Replay defense: reject signatures whose timestamp is too far from now.
	const ts = Number(timestamp);
	if (!Number.isFinite(ts)) return false;
	const skew = Math.abs(Math.floor(Date.now() / 1000) - ts);
	if (skew > SIGNATURE_TOLERANCE_SECONDS) return false;

	const rawBody = req.rawBody;
	if (!rawBody) return false;
	const expected = createHmac('sha256', secret)
		.update(`${timestamp}.${rawBody.toString('utf8')}`)
		.digest('hex');

	const providedBuf = Buffer.from(provided, 'hex');
	const expectedBuf = Buffer.from(expected, 'hex');
	return providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
}
