const KEY = 'infralert.onboarding.done';

export function hasFinishedOnboarding(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingFinished(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // ignore quota / private mode
  }
}
