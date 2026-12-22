// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { modelEvaluation } from '../../../../app/src/data/modelEvaluation';
import { HowItWorksScreen } from '../../../../app/src/screens/HowItWorksScreen';

describe('how it works page', () => {
  it('shows the measured numbers and the limits', () => {
    const { container } = render(
      <MemoryRouter>
        <HowItWorksScreen />
      </MemoryRouter>,
    );
    const text = container.textContent ?? '';
    for (const value of [
      modelEvaluation.overallPrecision,
      modelEvaluation.overallRecall,
      modelEvaluation.czechRecall,
      modelEvaluation.usCrackPrecision,
    ]) {
      expect(text).toContain(value);
    }
    expect(text).toMatch(/cannot detect/);
    expect(text).not.toMatch(/[;:]/);
  });
});
