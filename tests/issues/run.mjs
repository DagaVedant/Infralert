// Runs the server tests, then the app tests, even if the first set fails.
import { spawnSync } from 'node:child_process';

const failed = ['npx vitest run -c vitest.issues.config.ts', 'npm --prefix app run test:issues']
  .filter((command) => spawnSync(command, { stdio: 'inherit', shell: true }).status !== 0);
process.exit(failed.length ? 1 : 0);
