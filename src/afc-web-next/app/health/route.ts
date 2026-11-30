import { origin } from "../../lib/http";
export const dynamic = "force-dynamic";
export function GET() {
  try {
    origin(process.env.API_BASE_URL, "API_BASE_URL", "http://localhost:5181");
    origin(process.env.SITE_ORIGIN, "SITE_ORIGIN", "http://localhost:5183");
    return Response.json({ status: "ok", authentication: "unavailable" });
  } catch (error) {
    console.error("frontend-configuration-invalid", error instanceof Error ? error.message : "unknown");
    return Response.json({ status: "configuration invalid" }, { status: 503 });
  }
}
