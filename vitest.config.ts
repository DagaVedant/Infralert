import { configDefaults, defineConfig } from "vitest/config";

// `npm test` stays green: the open issue tests run with `npm run test:issues`
export default defineConfig({ test: { exclude: [...configDefaults.exclude, "tests/issues/**", "app/tests/issues/**"] } });
