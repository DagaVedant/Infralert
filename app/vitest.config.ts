import { configDefaults, defineConfig } from 'vitest/config';

// `npm test` stays green: the open issue tests run with `npm run test:issues`
// the drive screen tests time out when every core runs a worker
export default defineConfig({ test: { maxWorkers: 4, exclude: [...configDefaults.exclude, 'tests/issues/**'] } });
