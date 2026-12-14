// Issue #79
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, call, insert, newDevice, resetData, SPOT, uploadPhoto } from "./support.ts";

beforeEach(resetData);

async function hazardWithPhoto(): Promise<number> {
  const hazard = await addHazard();
  const owner = await newDevice();
  const clientId = crypto.randomUUID();
  const path = `${owner.id}/${clientId}`;
  await uploadPhoto(path);
  await insert("trips", {
    id: "t1", device_id: owner.id, started_at: new Date().toISOString(), vehicle: "car",
    imu_active: true, camera_active: true
  });
  await insert("events", {
    client_id: clientId, device_id: owner.id, trip_id: "t1", kind: "camera", category: "pothole",
    recorded_at: new Date().toISOString(), geom: `SRID=4326;POINT(${SPOT.lon} ${SPOT.lat})`,
    photo_path: path, hazard_id: hazard, outcome: "clustered"
  });
  return hazard;
}

describe("hazard photos are not public", () => {
  it("gives no photo without sign-in", async () => {
    const response = await call(`hazard?id=${await hazardWithPhoto()}`);
    expect(response.status).toBe(200);
    expect((await response.json()).photoUrl ?? null).toBeNull();
  });

  it("gives no photo to an ordinary signed-in device", async () => {
    const response = await call(`hazard?id=${await hazardWithPhoto()}`, await newDevice());
    expect(response.status).toBe(200);
    expect((await response.json()).photoUrl ?? null).toBeNull();
  });
});
