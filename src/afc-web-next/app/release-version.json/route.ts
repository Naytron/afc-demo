import revision from "../../revision.json";
import app from "../../package.json";
export const GET = () => Response.json({ ...revision, version: app.version }, { headers: { "Cache-Control": "no-store" } });
