import type { Metadata } from "next";
import { siteOrigin } from "./api";

export function pageMetadata(title: string, description: string, path: string, realData = false): Metadata {
  const url = new URL(path, siteOrigin()).href;
  return { title: `${title} | AFC Trophy`, description, alternates: { canonical: url },
    robots: { index: indexingEnabled() && realData, follow: indexingEnabled() && realData },
    openGraph: { title, description, url, siteName: "AFC Trophy", type: "website" } };
}
export const indexingEnabled = () => process.env.INDEXING_ENABLED === "true" && process.env.APP_ENVIRONMENT === "prod";
