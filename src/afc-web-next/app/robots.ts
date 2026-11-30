import type { MetadataRoute } from "next";
import { siteOrigin } from "../lib/api";
import { indexingEnabled } from "../lib/metadata";
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", ...(indexingEnabled() ? { allow: "/", disallow: ["/account", "/authentication"] } : { disallow: "/" }) },
    sitemap: `${siteOrigin()}/sitemap.xml` };
}
