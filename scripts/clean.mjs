import { rmSync } from 'node:fs';

// A stale dist/ would be published as-is, because package.json ships the whole folder.
rmSync(new URL('../dist/', import.meta.url), { recursive: true, force: true });
