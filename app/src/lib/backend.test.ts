import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('backend API client', () => {
  it('loads live hazard summaries using only the public anon key', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      id: 17,
      category: 'pothole',
      status: 'confirmed',
      severity: null,
      severityScore: null,
      lat: 37.4,
      lon: -122.1,
      heading: null,
      trips: 2,
      devices: 2,
      firstSeen: '2026-12-01',
      lastSeen: '2026-12-02',
      aiVerified: false,
      mine: false,
    }]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { fetchHazards } = await import('./backend');

    const hazards = await fetchHazards();

    expect(fetchMock).toHaveBeenCalledWith(
      'https://project.supabase.co/functions/v1/hazards',
      expect.anything(),
    );
    const requestOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(requestOptions.headers).get('apikey')).toBe('public-anon-key');
    expect(hazards[0]).toMatchObject({
      id: '17',
      title: 'Pothole #17',
      severity: null,
      severity_score: null,
      score_parts: { model: 0, crowd: 0, shape: 0, recency: 0 },
    });
  });

  it('surfaces API errors instead of turning them into successful empty results', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'service unavailable' }), { status: 503 }),
    ));
    const { fetchHazards } = await import('./backend');

    await expect(fetchHazards()).rejects.toThrow('service unavailable');
  });
});
