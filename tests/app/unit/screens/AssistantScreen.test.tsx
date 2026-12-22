// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../../../../app/src/strings';
import { AssistantScreen } from '../../../../app/src/screens/AssistantScreen';
import { CITY_URLS } from '../../../../app/src/lib/assistant';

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
    strings.assistant.cities.forEach(({ city }, i) => {
      expect(screen.getByRole('link', { name: city }).getAttribute('href')).toBe(CITY_URLS[i]);
    });

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'pothole near my home' },
    });
    fireEvent.click(screen.getByRole('button', { name: strings.assistant.ask }));

    expect(screen.getByRole('status').textContent).toBe(strings.assistant.unknown);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
