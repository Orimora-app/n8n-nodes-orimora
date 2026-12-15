import type {
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

type OrimoraContext = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

/**
 * Reads the instance address from the credential and normalises it.
 *
 * Orimora is self-hosted, so there is no default host to fall back to: an
 * empty or malformed value is reported as a configuration error instead of
 * surfacing later as an opaque "Invalid URL".
 */
export async function getOrimoraBaseUrl(ctx: OrimoraContext): Promise<string> {
	const credentials = await ctx.getCredentials('orimoraApi');
	const raw = typeof credentials.baseUrl === 'string' ? credentials.baseUrl.trim() : '';
	const baseUrl = raw.replace(/\/+$/, '');

	if (!/^https?:\/\/[^/]/i.test(baseUrl)) {
		throw new NodeOperationError(
			ctx.getNode(),
			'The Base URL in the Orimora API credential is missing or invalid',
			{
				description:
					'Enter the address of your own Orimora instance, including the protocol — for example https://wiki.example.com',
			}
		);
	}

	return baseUrl;
}

/**
 * Sends an authenticated request to the Orimora instance of the credential.
 *
 * `options.url` is the path below the base URL (e.g. `/api/v1/documents`).
 * The API key is attached by n8n through the credential's `authenticate`
 * block, so it never passes through node code.
 *
 * @param notFoundMessage - replaces the generic HTTP 404 message when given
 */
export async function orimoraApiRequest<T>(
	ctx: OrimoraContext,
	options: IHttpRequestOptions,
	notFoundMessage?: string
): Promise<T> {
	const baseUrl = await getOrimoraBaseUrl(ctx);

	try {
		return (await ctx.helpers.httpRequestWithAuthentication.call(ctx, 'orimoraApi', {
			...options,
			url: `${baseUrl}${options.url}`,
		})) as T;
	} catch (error) {
		const apiError = new NodeApiError(ctx.getNode(), error as JsonObject);
		if (notFoundMessage !== undefined && apiError.httpCode === '404') {
			throw new NodeOperationError(ctx.getNode(), notFoundMessage);
		}
		throw apiError;
	}
}
