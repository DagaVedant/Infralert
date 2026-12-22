// Issue #89. Hidden in the shipped build, or plainly labeled as part of the demo.
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { currentPath, finishOnboarding, open, pageText } from './support';

beforeEach(finishOnboarding);

const labeled = () => /for the demo|demo only|demo tool|demo feature|demonstration/i.test(pageText());

describe('developer screens in the shipped build', () => {
  it('are not listed in Settings', async () => {
    await open('/settings', { production: true });
    if (labeled()) return;
    expect(screen.queryAllByText(/^(Recorder mode|Bench mode|Crowd demo)$/)).toHaveLength(0);
  });

  for (const url of ['/settings/recorder', '/settings/bench', '/demo']) {
    it(`${url} cannot be opened by typing the address`, async () => {
      const { strings } = await open(url, { production: true });
      if (labeled()) return;
      expect(currentPath() !== url || pageText().includes(strings.notFound.body)).toBe(true);
    });
  }
});
