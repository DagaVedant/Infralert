// Issue #87
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { click, currentPath, open, pageText } from './support';

describe('first run', () => {
  it('opens onboarding', async () => {
    await open('/');
    expect(currentPath()).toBe('/onboarding');
  });

  it('does not show it again once finished', async () => {
    await open('/');
    click('Skip');
    await open('/');
    expect(currentPath()).toBe('/map');
  });

  it('states the age limit of 13', async () => {
    await open('/onboarding');
    let text = pageText();
    for (let step = 0; step < 6 && screen.queryByRole('button', { name: 'Next' }); step++) {
      click('Next');
      text += pageText();
    }
    expect(text).toMatch(/13\s*(\+|or older|and older|years)|(at least|over|under|younger than)\s+13/i);
  });
});
