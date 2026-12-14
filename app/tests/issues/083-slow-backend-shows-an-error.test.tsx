// Issue #83. A request that never answers must give up within 30 seconds.
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { open } from './support';

function backendThatNeverAnswers() {
  vi.stubGlobal('fetch', vi.fn((_input: unknown, init: RequestInit = {}) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  })));
}

describe('a backend that never answers', () => {
  it('shows the error state on a hazard page instead of loading forever', async () => {
    backendThatNeverAnswers();
    const { strings } = await open('/hazard/17', { live: true });
    expect(await screen.findAllByText(strings.hazard.errorTitle, {}, { timeout: 32_000 })).not.toHaveLength(0);
  });
});
