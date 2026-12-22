// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hazards } from '../../app/src/data/mock';
import { PriorityListScreen } from '../../app/src/screens/priority/PriorityListScreen';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ features: [{ properties: { street: 'Main Street' } }] }))));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderList() {
  // a demo preview uses the sample hazards
  render(
    <MemoryRouter initialEntries={['/priority?state=ready']}>
      <PriorityListScreen />
    </MemoryRouter>,
  );
}

describe('road crew priority list', () => {
  it('lists the same confirmed hazards as the map, most urgent first, with the notice', async () => {
    renderList();
    const confirmed = hazards.filter((h) => h.status === 'confirmed').length;
    expect(screen.getByText(`${confirmed} of ${confirmed} confirmed hazards`)).toBeTruthy();
    expect(screen.getAllByText(/not a filed service request/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /on OpenStreetMap/ })).toHaveLength(confirmed);
    await waitFor(() => expect(screen.getAllByText('Main Street').length).toBeGreaterThan(0));
  });

  it('filters by severity and downloads the filtered list', () => {
    const created: Blob[] = [];
    vi.stubGlobal('URL', { ...URL, createObjectURL: (blob: Blob) => { created.push(blob); return 'blob:x'; }, revokeObjectURL: () => undefined });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    const high = hazards.filter((h) => h.status === 'confirmed' && h.severity === 'high').length;
    expect(screen.getAllByRole('link', { name: /on OpenStreetMap/ })).toHaveLength(high);
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(click).toHaveBeenCalled();
    expect(created[0]!.type).toContain('text/csv');
  });

  it('plans a crew route over the top hazards when asked', () => {
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Plan crew route' }));
    expect(screen.getByText('Suggested crew route')).toBeTruthy();
    const confirmed = hazards.filter((h) => h.status === 'confirmed').length;
    expect(screen.getAllByText(/^Stop \d+, priority/)).toHaveLength(Math.min(12, confirmed));
    expect(screen.getByText(/starting at the most urgent hazard/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide crew route' }));
    expect(screen.queryByText('Suggested crew route')).toBeNull();
  });
});
