// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { enqueueReport } from '../src/lib/reportQueue';
import { ReportsScreen } from '../src/screens/ReportsScreen';
import { strings } from '../src/strings';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

beforeEach(() => localStorage.clear());

it('lists a report that is still waiting to send', () => {
  render(<MemoryRouter><ReportsScreen /></MemoryRouter>);
  cleanup();
  enqueueReport({ category: 'pothole', lat: 1, lon: 2, approxLocation: false, notes: '' });
  render(<MemoryRouter><ReportsScreen /></MemoryRouter>);
  expect(screen.getByText(strings.report.categoryLabels.pothole)).toBeTruthy();
});
