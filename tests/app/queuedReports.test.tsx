// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { enqueueReport, pendingReports } from '../../app/src/lib/reportQueue';
import { ReportsScreen } from '../../app/src/screens/ReportsScreen';
import { strings } from '../../app/src/strings';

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
  // one sample pothole report plus the queued one
  expect(screen.getAllByText(strings.report.categoryLabels.pothole)).toHaveLength(2);
});

it('sends a refused report again when Retry is pressed', () => {
  enqueueReport({ category: 'pothole', lat: 1, lon: 2, approxLocation: false, notes: '' });
  const [report] = pendingReports();
  localStorage.setItem('infralert.report.queue', JSON.stringify([{ ...report, error: 'Photo needed' }]));
  render(<MemoryRouter><ReportsScreen /></MemoryRouter>);
  expect(screen.getByText(/Photo needed/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: strings.reports.retry }));
  expect(pendingReports()[0]!.error).toBeUndefined();
  expect(screen.queryByText(/Photo needed/)).toBeNull();
});
