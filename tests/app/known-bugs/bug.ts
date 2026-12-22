import { it } from 'vitest';

/**
 * A test for a bug that is still open. It checks the correct behaviour, so it fails today, and
 * `it.fails` turns that into a pass to keep `npm test` green. Once the bug is fixed the test goes
 * red: change `bug(` to `it(` and it becomes a normal regression test.
 *
 * To see every open bug fail with its real message: SHOW_BUGS=1 npx vitest run tests/known-bugs
 */
export const bug = process.env.SHOW_BUGS ? it : it.fails;
