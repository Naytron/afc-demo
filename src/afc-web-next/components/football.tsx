/* eslint-disable @next/next/no-img-element -- Local attributed crest assets already have fixed dimensions. */
import Link from "next/link";
import type { DataContext, Fixture, Snapshot } from "../lib/contracts";
import { LocalTime, Retry } from "./interactive";

const stems = new Set(["arsenal", "aston-villa", "bournemouth", "brentford", "brighton", "chelsea",
  "coventry-city", "crystal-palace", "everton", "fulham", "hull-city", "ipswich", "leeds-united",
  "liverpool", "manchester-city", "manchester-united", "newcastle", "nottingham-forest",
  "sunderland", "tottenham", "burnley", "west-ham-united", "leicester-city", "southampton"]);
const aliases: Record<string, string> = {
  "Arsenal FC": "arsenal", "Brighton & Hove Albion": "brighton", "Ipswich Town": "ipswich",
  "Leeds": "leeds-united", "Newcastle United": "newcastle", "Tottenham Hotspur": "tottenham",
  "West Ham": "west-ham-united", "Leicester": "leicester-city",
};
export const isArsenal = (row: Snapshot["standings"][number]) => ["Arsenal", "Arsenal FC"].includes(row.teamName);
export function TeamBadge({ name }: { name: string }) {
  const stem = aliases[name] ?? name.toLowerCase().replaceAll(" ", "-");
  return stems.has(stem)
    ? <span className="team-badge team-crest" aria-hidden="true"><img src={`/images/${stem}.png`} alt="" width="38" height="42" decoding="async" /></span>
    : <span className="team-badge" aria-hidden="true">{name.split(" ").filter(word => word !== "&").slice(0, 3).map(word => word[0]).join("")}</span>;
}
const paths: Record<string, string[]> = {
  PL: ["M19 11h26v10c0 12-6 19-13 19s-13-7-13-19Z M19 15H9v8c0 9 6 13 14 13 M45 15h10v8c0 9-6 13-14 13 M32 40v12 M22 55h20", "m23 7 3-4 6 4 6-4 3 4"],
  CL: ["M20 9h24v13c0 10-5 18-12 18s-12-8-12-18Z M20 12C3 1 4 36 23 32 M44 12C61 1 60 36 41 32 M32 40v12 M23 55h18", "m32 16 2 5 5 1-4 4 1 5-4-3-4 3 1-5-4-4 5-1Z"],
  FAC: ["M20 12h24l-3 19-9 10-9-10Z M20 16H10l4 14 11 5 M44 16h10l-4 14-11 5 M32 41v10 M21 55h22 M24 7h16", "M13 18 7 45 M51 18l6 27"],
  EFL: ["M23 7h18l4 22-13 12-13-12Z M23 12H10v11l10 10 M41 12h13v11L44 33 M32 41v10 M21 55h22", "M27 17h10 M27 23h10"],
};
export function CompetitionArt({ id }: { id: string }) {
  const artwork = Object.hasOwn(paths, id) ? paths[id] : paths.EFL;
  return <svg className="competition-art" viewBox="0 0 64 64" aria-hidden="true" focusable="false">{artwork.map((d, index) => <path key={index} d={d} />)}</svg>;
}
export function DataNotice({ data }: { data: DataContext | null }) {
  if (!data) return <aside className="data-notice">Data source metadata not supplied.</aside>;
  return <aside className="data-notice" aria-label="Data source">
    <span className="badge">{data.isDemo ? "Demo · not live" : "Provider data"}</span><span>{data.season}</span>
    <span>{data.isDemo && data.referenceUtc ? `Fixed sample as of ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(data.referenceUtc))} · not real results or a current club roster` : data.sourceLabel}</span>
  </aside>;
}
export function FixtureSummary({ fixture }: { fixture: Fixture }) {
  return <>
    <div className="fixture-meta"><span className="badge">{fixture.status === 1 ? `Live${fixture.minute === null ? "" : ` · ${fixture.minute}'`}` : fixture.status === 2 ? "Full time" : "Next match"}</span><span>{fixture.competition.name}</span>{fixture.round && <span>{fixture.round}</span>}</div>
    <div className="fixture-matchup"><div><TeamBadge name={fixture.homeTeam} /><strong>{fixture.homeTeam}</strong><small>Home</small></div>
      <span className="match-score">{fixture.homeScore !== null && fixture.awayScore !== null ? `${fixture.homeScore} – ${fixture.awayScore}` : <span>vs</span>}</span>
      <div><TeamBadge name={fixture.awayTeam} /><strong>{fixture.awayTeam}</strong><small>Away</small></div></div>
    <p className="kickoff"><LocalTime value={fixture.kickoffUtc} /></p>
    {fixture.status === 1 && (fixture.homeScore === null || fixture.awayScore === null) && <p className="muted">Live score is not available from the source.</p>}
  </>;
}
export function Unavailable({ retry }: { retry: string }) {
  return <section className="state-panel"><h2>Couldn&apos;t load the football data</h2><p role="alert">The football service is unavailable. Please try again.</p><Retry label={retry} /></section>;
}
export function AccountsUnavailable() {
  return <section className="sign-in" aria-labelledby="sign-in-heading"><span className="badge">Coming soon</span>
    <h2 id="sign-in-heading">Never miss the team sheet</h2><p>Accounts and lineup alerts are coming soon. Sign-in requires later identity setup; notification delivery is not active.</p><p className="muted">No account needed to explore the season.</p></section>;
}
export function BackLink({ children = "Trophy cabinet" }: { children?: React.ReactNode }) {
  return <Link prefetch={false} className="back-link" href="/">← {children}</Link>;
}
