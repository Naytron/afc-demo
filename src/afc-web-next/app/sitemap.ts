import type { MetadataRoute } from "next";
import { getHome, siteOrigin } from "../lib/api";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const home = await getHome();
  if (home.data?.isDemo !== false) return [];
  return ["/", ...home.competitions.map(c => `/competitions/${encodeURIComponent(c.competition.id)}`),
    ...(home.featuredFixture ? [`/fixtures/${encodeURIComponent(home.featuredFixture.id)}`] : [])]
    .map(path => ({ url: new URL(path, siteOrigin()).href }));
}
