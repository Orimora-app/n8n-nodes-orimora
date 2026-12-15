import { cpSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// tsc only emits .js/.d.ts. n8n resolves `file:` icons and the codex
// (`*.node.json`) relative to the compiled node, so both have to sit next to
// it under dist/ with the source folder structure intact.
const root = fileURLToPath(new URL('..', import.meta.url));
const SOURCE_DIRS = ['nodes', 'credentials'];
const ASSET_PATTERN = /\.(svg|png|json)$/;

for (const dir of SOURCE_DIRS) {
	for (const entry of readdirSync(join(root, dir), { recursive: true })) {
		if (!ASSET_PATTERN.test(entry)) continue;
		cpSync(join(root, dir, entry), join(root, 'dist', dir, entry));
	}
}
