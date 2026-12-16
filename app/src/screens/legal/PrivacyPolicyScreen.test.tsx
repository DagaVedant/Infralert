// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PrivacyPolicyScreen } from './PrivacyPolicyScreen';

describe('privacy policy disclosures', () => {
  it('names collected data, destinations, retention, age, and current external services', () => {
    render(
      <MemoryRouter>
        <PrivacyPolicyScreen />
      </MemoryRouter>,
    );

    const page = screen.getByRole('heading', { name: 'Privacy policy' }).parentElement!;
    expect(within(page).getByText(/13 or older/)).toBeTruthy();
    expect(within(page).getByText(/current report screen does not collect or attach photos/i)).toBeTruthy();
    expect(within(page).getByText(/location.*not continuously uploaded/i)).toBeTruthy();
    expect(within(page).getByText(/no automatic expiry/)).toBeTruthy();
    expect(within(page).getByText(/does not collect or upload report photos/i)).toBeTruthy();
    expect(within(page).getByText(/OpenFreeMap/)).toBeTruthy();
    expect(within(page).getByText(/Google Maps/)).toBeTruthy();
    expect(within(page).getByText(/Open-Meteo/)).toBeTruthy();
    expect(within(page).getByText(/incident report.*saved on this device only/i)).toBeTruthy();
    expect(within(page).getByText(/does not use an online search or routing API/)).toBeTruthy();
  });
});
