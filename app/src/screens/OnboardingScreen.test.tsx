// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { OnboardingScreen } from './OnboardingScreen';

describe('drive permission onboarding', () => {
  it('explains each permission, denial recovery, and mounting safety before starting', () => {
    render(
      <MemoryRouter>
        <OnboardingScreen />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByRole('heading', { name: 'Permissions and safe mounting' })).toBeTruthy();
    expect(screen.getByText(/camera access.*motion access.*location/i)).toBeTruthy();
    expect(screen.getByText(/If you deny access.*browser or device settings/i)).toBeTruthy();
    expect(screen.getByText(/Secure the phone mount.*never handle the phone while moving/i)).toBeTruthy();
  });
});
