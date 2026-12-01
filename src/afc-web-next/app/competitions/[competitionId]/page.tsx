import { notFound } from "next/navigation";
import { getCompetition } from "../../../lib/api";
import { ApiError } from "../../../lib/http";
import { pageMetadata } from "../../../lib/metadata";
import { BackLink, CompetitionArt, DataNotice, isArsenal, TeamBadge, Unavailable } from "../../../components/football";

type Props = { params: Promise<{ competitionId: string }> };
export async function generateMetadata({ params }: Props) {
  const { competitionId } = await params;
  const snapshot = await getCompetition(competitionId).catch(() => null);
  return pageMetadata(snapshot?.competition.name ?? "Competition", "Arsenal standings and cup progress, with clearly labeled data sources.", `/competitions/${encodeURIComponent(competitionId)}`, snapshot?.data?.isDemo === false);
}
export default async function Competition({ params }: Props) {
  const { competitionId } = await params;
  const snapshot = await getCompetition(competitionId).catch(error => {
    if (error instanceof ApiError && error.status === 404) notFound();
    console.error("competition-unavailable", error instanceof Error ? error.name : "unknown");
    return null;
  });
  if (!snapshot) return <><BackLink /><Unavailable retry="Retry competition" /></>;
  const { competition: c, progress, standings } = snapshot;
  const arsenal = standings.find(isArsenal);
  const leader = standings.reduce((best, row) => row.position < best.position ? row : best, standings[0]);
  return <><BackLink /><section className="competition-header"><CompetitionArt id={c.id} /><div><p className="eyebrow">The season, competition by competition</p><h1>{c.name}</h1></div></section>
    <DataNotice data={snapshot.data} />
    {c.format === "knockout" ? <section className="cup-progress"><span className="badge">{c.isEliminated ? "Eliminated" : progress ? "In the running" : "Progress unavailable"}</span>
      <h2>{progress?.isComplete ? "Our run ended here" : "The next chapter"}</h2><p className="progress-round">{progress?.round ?? "Round not supplied"}</p>
      {progress ? <><p>Opponent: <strong>{progress.opponent}</strong></p><p>{progress.summary}</p></> : <p>The source has not supplied round or result information.</p>}</section>
      : standings.length === 0 ? <section className="state-panel"><h2>No standings yet</h2><p>The source has not supplied a table for this competition.</p></section>
      : <>{arsenal && <section className="arsenal-summary" aria-label="Arsenal competition summary"><TeamBadge name="Arsenal" /><div><h2>Arsenal in the race</h2><p>Position {arsenal.position} · {arsenal.points} points · {arsenal.played} played</p></div>
        <p className="points-gap">{arsenal.position === 1 ? "Leading the table" : `${Math.max(0, leader.points - arsenal.points)} points behind ${leader.teamName}`}</p></section>}
        <section className="standings-panel"><div className="section-heading"><h2>{c.id === "CL" ? "League phase standings" : "Standings"}</h2><p>{snapshot.isFullTable ? `${snapshot.data?.isDemo ? "Full sample table" : "Full table"} · ${standings.length} clubs` : "Table excerpt · not the full field"}</p></div>
          <p className="scroll-hint" id="table-help">Position, team and points come first. Swipe or scroll for all statistics.</p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Scrollable standings" aria-describedby="table-help"><table><caption className="sr-only">{c.name} — {snapshot.data?.season ?? "standings"}. P: played, W: won, D: drawn, L: lost, GD: goal difference, Pts: points.</caption>
            <thead><tr>{["Pos", "Team", "Pts", "P", "W", "D", "L", "GD"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{standings.map((row, index) => <tr key={row.teamId || index} className={isArsenal(row) ? "arsenal-row" : ""}><td>{row.position}</td>
              <th scope="row" className="team-cell"><span className="team-identity"><TeamBadge name={row.teamName} /><span>{row.teamName}</span></span></th>
              <td className="points">{row.points}</td><td>{row.played}</td><td>{row.won}</td><td>{row.drawn}</td><td>{row.lost}</td><td>{row.goalDifference}</td></tr>)}</tbody>
          </table></div></section></>}
  </>;
}
