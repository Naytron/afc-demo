import revision from "../../revision.json";
export const GET = () => Response.json(revision, { headers: { "Cache-Control": "no-store" } });
