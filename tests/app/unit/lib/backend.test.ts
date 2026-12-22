import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('@supabase/supabase-js');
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
    const { fetchHazards } = await import('../../../../app/src/lib/backend');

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
    const { fetchHazards } = await import('../../../../app/src/lib/backend');

    await expect(fetchHazards()).rejects.toThrow('service unavailable');
  });

  it('uses the authenticated moderator endpoint for queue reads and actions', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');
    vi.doMock('@supabase/supabase-js', () => ({
      createClient: () => ({
        auth: {
          getSession: async () => ({
            data: { session: { access_token: 'moderator-session-token' } },
            error: null,
          }),
        },
      }),
    }));
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({
        hazards: [],
        zones: [],
        devices: [],
        truncated: { hazards: false, zones: false, devices: false },
      }), { status: 200 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const {
      createModeratorZone,
      dismissModeratorHazard,
      fetchModeratorQueue,
      removeModeratorZone,
      setModeratorDeviceBlocked,
    } = await import('../../../../app/src/lib/backend');

    await fetchModeratorQueue();
    await setModeratorDeviceBlocked('11111111-1111-4111-8111-111111111111', true);
    await setModeratorDeviceBlocked('11111111-1111-4111-8111-111111111111', false);
    await dismissModeratorHazard(17, 'other');
    await createModeratorZone({ lat: 37.4, lon: -122.1, reason: 'other' });
    await removeModeratorZone(9);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers((init as RequestInit).headers).get('Authorization'))
        .toBe('Bearer moderator-session-token');
    }
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://project.supabase.co/functions/v1/moderate');
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).method).toBe('GET');
    expect(JSON.parse((fetchMock.mock.calls[1]?.[1] as RequestInit).body as string)).toEqual({
      action: 'block_device',
      deviceId: '11111111-1111-4111-8111-111111111111',
    });
    expect(JSON.parse((fetchMock.mock.calls[2]?.[1] as RequestInit).body as string)).toEqual({
      action: 'unblock_device',
      deviceId: '11111111-1111-4111-8111-111111111111',
    });
    expect(JSON.parse((fetchMock.mock.calls[3]?.[1] as RequestInit).body as string)).toEqual({
      action: 'dismiss_hazard',
      hazardId: 17,
      reason: 'other',
    });
    expect(JSON.parse((fetchMock.mock.calls[4]?.[1] as RequestInit).body as string)).toEqual({
      action: 'create_zone',
      lat: 37.4,
      lon: -122.1,
      reason: 'other',
    });
    expect(JSON.parse((fetchMock.mock.calls[5]?.[1] as RequestInit).body as string)).toEqual({
      action: 'remove_zone',
      zoneId: 9,
    });
  });

  it('surfaces moderator authorization failures', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');
    vi.doMock('@supabase/supabase-js', () => ({
      createClient: () => ({
        auth: {
          getSession: async () => ({
            data: { session: { access_token: 'non-moderator-token' } },
            error: null,
          }),
        },
      }),
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'moderator access required' }), { status: 403 }),
    ));
    const { fetchModeratorQueue } = await import('../../../../app/src/lib/backend');

    await expect(fetchModeratorQueue()).rejects.toThrow('moderator access required');
  });
});
