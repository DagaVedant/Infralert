// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSettings } from '../../app/src/lib/settings';
import { SettingsScreen } from '../../app/src/screens/SettingsScreen';

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <SettingsScreen />
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('settings that stick', () => {
  it('saves spoken alerts, unit and mount height across a reload', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('switch', { name: 'Spoken alerts' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Imperial' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase mount height' }));
    expect(getSettings()).toMatchObject({ spokenAlerts: false, distanceUnit: 'imperial', mountHeightCm: 130 });

    cleanup();
    renderSettings();
    expect(screen.getByRole('tab', { name: 'Imperial' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('130 cm')).toBeTruthy();
  });
});
