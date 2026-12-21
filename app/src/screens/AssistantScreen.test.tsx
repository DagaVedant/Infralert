// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../strings';
import { AssistantScreen } from './AssistantScreen';

describe('assistant screen privacy', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('lists city claim pages and never sends the question online', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    render(
      <MemoryRouter>
        <AssistantScreen />
      </MemoryRouter>,
    );

    expect(screen.getByText(strings.assistant.intro)).toBeTruthy();
    for (const { city, url } of strings.assistant.cities) {
      expect(screen.getByRole('link', { name: city }).getAttribute('href')).toBe(url);
    }

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'pothole near my home' },
    });
    fireEvent.click(screen.getByRole('button', { name: strings.assistant.ask }));

    expect(screen.getByRole('status').textContent).toBe(strings.assistant.unknown);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
