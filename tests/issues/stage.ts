import { tmpdir } from "node:os";
import { join } from "node:path";

/** Temporary copy of the backend that the tests run against. */
export const STAGE = join(tmpdir(), "infralert-issue-tests");
