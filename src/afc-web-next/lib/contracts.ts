import { z } from "zod";

const competition = z.object({
  id: z.string().min(1), name: z.string().min(1), shortName: z.string(),
  isEliminated: z.boolean(), format: z.enum(["league", "knockout"]),
});
const data = z.object({
  isDemo: z.boolean(), season: z.string(),
  referenceUtc: z.iso.datetime({ offset: true }).nullable(), sourceLabel: z.string(),
});
const fixture = z.object({
  id: z.string().min(1), competition, homeTeam: z.string(), awayTeam: z.string(),
  kickoffUtc: z.iso.datetime({ offset: true }), status: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  homeScore: z.number().int().nullable(), awayScore: z.number().int().nullable(),
  round: z.string().nullable(), venue: z.string().nullable(), minute: z.number().int().nullable(),
});
export const snapshotSchema = z.object({
  competition,
  standings: z.array(z.object({
    position: z.number().int().positive(), played: z.number().int().nonnegative(),
    won: z.number().int().nonnegative(), drawn: z.number().int().nonnegative(),
    lost: z.number().int().nonnegative(), goalDifference: z.number().int(),
    points: z.number().int(), teamName: z.string(), teamId: z.string(),
  })),
  progress: z.object({ round: z.string(), opponent: z.string(), summary: z.string(), isComplete: z.boolean() }).nullable(),
  data: data.nullable(), isFullTable: z.boolean(),
});
export const homeSchema = z.object({
  featuredFixture: fixture.nullable(), competitions: z.array(snapshotSchema),
  isLineupNotificationEnabled: z.boolean(), data: data.nullable(),
});
export const detailSchema = z.object({ fixture, data });
export const configurationSchema = z.object({
  displayName: z.string(), environment: z.string(), testValue: z.string(),
  authentication: z.object({ enabled: z.boolean() }),
});
export type Snapshot = z.infer<typeof snapshotSchema>;
export type Fixture = z.infer<typeof fixture>;
export type DataContext = z.infer<typeof data>;
