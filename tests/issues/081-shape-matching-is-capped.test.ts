// Issue #81
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, newDevice, resetData, SPOT, sqlValue } from "./support.ts";

beforeEach(resetData);

describe("shape matching on a busy hazard", () => {
  it("compares only a capped number of recent windows", async () => {
    const hazard = await addHazard();
    const device = await newDevice();
    // 200 reports would be 19,900 comparisons if every pair were compared
    const calls = sqlValue(`
      set track_functions = 'all';
      begin;
      insert into public.trips (id, device_id, started_at, vehicle, imu_active, camera_active)
      values ('t1', '${device.id}', now(), 'car', true, true);
      insert into public.events (client_id, device_id, trip_id, kind, category, recorded_at, geom, shape, imu_window, hazard_id, outcome)
      select gen_random_uuid(), '${device.id}', 't1', 'imu', 'pothole', now() - make_interval(secs => n),
        'SRID=4326;POINT(${SPOT.lon} ${SPOT.lat})', 'pothole',
        array(select sin(i + n)::real from generate_series(1, 64) i), ${hazard}, 'clustered'
      from generate_series(1, 200) n;
      select public.recompute_hazard(${hazard});
      select coalesce(pg_stat_get_xact_function_calls(
        'public.dtw_similarity(real[],real[],integer,integer,double precision,double precision)'::regprocedure), 0);
      rollback;
    `);
    expect(Number(calls.split(/\s+/).pop())).toBeLessThanOrEqual(5000);
  }, 120_000);
});
