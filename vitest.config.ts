import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['{client,gateway,report,web}/test/**/*.test.ts'], testTimeout: 60_000 } });
