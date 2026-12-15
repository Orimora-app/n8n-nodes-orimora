import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class OrimoraApi implements ICredentialType {
	name = 'orimoraApi';
	displayName = 'Orimora API';
	icon: Icon = 'file:../nodes/Orimora/orimora.svg';
	documentationUrl = 'https://docs.orimora.com/guides/api-overview/#authentication';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Your Orimora API key (Settings → Developers → API Keys)',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: '',
			placeholder: 'https://wiki.example.com',
			required: true,
			description:
				'Address of your own Orimora instance, including the protocol. Orimora is self-hosted, so there is no shared default.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.trim().replace(new RegExp("/+$"), "")}}',
			url: '/api/v1/me',
			method: 'GET',
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'data.id',
					value: undefined,
					message: 'API key is invalid or the base URL is incorrect',
				},
			},
		],
	};
}
