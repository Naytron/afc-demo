import "server-only";
import { cache } from "react";
import { origin, readApi } from "./http";
import { configurationSchema, detailSchema, homeSchema, snapshotSchema } from "./contracts";

const base = () => origin(process.env.API_BASE_URL, "API_BASE_URL", "http://localhost:5181");
export const getHome = cache(() => readApi(base(), "/api/home", homeSchema));
export const getCompetition = cache((id: string) =>
  readApi(base(), `/api/competitions/${encodeURIComponent(id)}`, snapshotSchema));
export const getFixture = cache((id: string) =>
  readApi(base(), `/api/fixtures/${encodeURIComponent(id)}`, detailSchema));
export const getConfiguration = cache(() => readApi(base(), "/api/configuration", configurationSchema));
export const siteOrigin = () => origin(process.env.SITE_ORIGIN, "SITE_ORIGIN", "http://localhost:5183");
