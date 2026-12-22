// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { strings } from '../../../../app/src/strings';
import { OnboardingScreen } from '../../../../app/src/screens/OnboardingScreen';

it('explains each permission, what to do when blocked, and how to mount', () => {
  render(
    <MemoryRouter>
      <OnboardingScreen />
    </MemoryRouter>,
  );
  for (let i = 0; i < strings.onboarding.steps.length - 2; i += 1) {
    fireEvent.click(screen.getByRole('button', { name: strings.onboarding.next }));
  }
  for (const item of strings.onboarding.permissions) {
    expect(screen.getByText(item.title)).toBeTruthy();
  }
  expect(screen.getByText(strings.onboarding.mount[0]!)).toBeTruthy();
});
