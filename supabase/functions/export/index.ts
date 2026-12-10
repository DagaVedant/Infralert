import { isHazardCategory } from "../../../packages/core/validate.ts";
import {
  createServiceClient,
  errorResponse,
  failureResponse,
  jsonResponse,
  methodNotAllowed,
  optionsResponse
} from "../_shared/http.ts";

type ExportRow = Record<string, unknown> & {
  id: number;
  category: string;
  status: string;
  lat: number;
  lon: number;
};

const csvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
};

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS");

  try {
    const url = new URL(request.url);
    const allowed = new Set(["format", "category", "severity", "status", "since"]);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key)) return errorResponse(`${key} is not allowed`, 400);
    }
    const format = url.searchParams.get("format") ?? "geojson";
    if (format !== "csv" && format !== "geojson") return errorResponse("format must be csv or geojson", 400);
    const category = url.searchParams.get("category");
    if (category !== null && !isHazardCategory(category)) return errorResponse("category is invalid", 400);
    const severity = url.searchParams.get("severity");
    if (severity !== null && !["low", "medium", "high"].includes(severity)) {
      return errorResponse("severity is invalid", 400);
    }
    const status = url.searchParams.get("status") ?? "public";
    if (!["public", "all", "confirmed", "possibly_fixed"].includes(status)) {
      return errorResponse("status is invalid", 400);
    }
    const since = url.searchParams.get("since");
    if (since !== null && !/^\d{4}-\d{2}-\d{2}$/.test(since)) {
      return errorResponse("since must be YYYY-MM-DD", 400);
    }

    const db = createServiceClient();
    const { data, error } = await db.rpc("list_hazards", {
      p_west: null,
      p_south: null,
      p_east: null,
      p_north: null,
      p_category: category,
      p_status: status,
      p_since: since,
      p_device_id: null,
      p_limit: 1000
    });
    if (error || !Array.isArray(data)) throw new Error("export query failed");
    const rows = (data as ExportRow[]).filter((row) =>
      severity === null || row.severity === severity
    );
    const notice = "Community-reported data; may be incomplete and is not an official record.";
    const filename = `infralert-hazards.${format}`;
    if (format === "csv") {
      const fields = [
        "id", "category", "status", "severity", "severity_score", "lat", "lon",
        "heading", "trips", "devices", "first_seen", "last_seen", "confirmed_at",
        "ai_verified", "map_url"
      ];
      const lines = [
        `# ${notice}`,
        fields.join(","),
        ...rows.map((row) => {
          const lat = Number(row.lat).toFixed(5);
          const lon = Number(row.lon).toFixed(5);
          const mapUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
          return [
            row.id, row.category, row.status, row.severity, row.severityScore,
            lat, lon, row.heading, row.trips, row.devices, row.firstSeen,
            row.lastSeen, row.confirmedAt, row.aiVerified, mapUrl
          ].map(csvCell).join(",");
        })
      ];
      return new Response(lines.join("\r\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "X-Data-Notice": notice,
          "Access-Control-Allow-Origin": "*"
        }
      });
    }

    const features = rows.map((row) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [Number(row.lon), Number(row.lat)] },
      properties: {
        id: row.id,
        category: row.category,
        status: row.status,
        severity: row.severity,
        severity_score: row.severityScore,
        heading: row.heading,
        trips: row.trips,
        devices: row.devices,
        first_seen: row.firstSeen,
        last_seen: row.lastSeen,
        confirmed_at: row.confirmedAt,
        ai_verified: row.aiVerified,
        map_url: `https://www.google.com/maps/search/?api=1&query=${Number(row.lat).toFixed(5)},${Number(row.lon).toFixed(5)}`
      }
    }));
    return new Response(JSON.stringify({
      type: "FeatureCollection",
      name: "Infralert hazards",
      notice,
      features
    }), {
      headers: {
        "Content-Type": "application/geo+json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Data-Notice": notice,
        "Access-Control-Allow-Origin": "*"
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.endsWith("is invalid")) return errorResponse(error.message, 400);
    return failureResponse(error);
  }
});
