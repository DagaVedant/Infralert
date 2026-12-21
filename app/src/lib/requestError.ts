/** The server answered, but not with success. */
export class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'RequestError';
  }
}

/** Statuses that can pass later without changing what is sent: sign-in, timeout and rate limit. */
const WORTH_RETRYING = new Set([401, 403, 408, 429]);

/** True when the server refused this exact content, so sending it again cannot work. */
export function isRefused(error: unknown): boolean {
  if (!(error instanceof RequestError)) return false;
  return error.status >= 400 && error.status < 500 && !WORTH_RETRYING.has(error.status);
}
