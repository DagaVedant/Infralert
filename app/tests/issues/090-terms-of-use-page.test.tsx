// Issue #90
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { finishOnboarding, open, pageText } from './support';

beforeEach(finishOnboarding);

describe('terms of use', () => {
  it('can be opened from Settings and is a real page', async () => {
    const { strings } = await open('/settings');
    const entry = screen.getByText(/terms/i);
    fireEvent.click(entry);
    expect(pageText()).not.toContain(strings.notFound.body);
    expect(screen.getByRole('heading', { name: /terms/i })).toBeTruthy();
    expect(pageText().length).toBeGreaterThan(400);
  });
});
