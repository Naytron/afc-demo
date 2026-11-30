import Link from "next/link";
import { Suspense } from "react";
import { getConfiguration, getHome } from "../lib/api";
import { pageMetadata } from "../lib/metadata";
import { AccountsUnavailable, CompetitionArt, DataNotice, FixtureSummary, isArsenal, Unavailable } from "../components/football";
import { LocalTime } from "../components/interactive";

export async function generateMetadata() {
  const home = await getHome().catch(() => null);
  return pageMetadata("Arsenal this season", "The next Arsenal fixture, title race and every cup run. Clearly labeled demo or provider data.", "/", home?.data?.isDemo === false);
}
const ordinal = (n: number) => [11, 12, 13].includes(n % 100) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th");
async function Configuration() {
  let config;
  try {
    config = await getConfiguration();
  } catch (error) {
    console.error("public-configuration-unavailable", error instanceof Error ? error.name : "unknown");
  }
  return config
    ? <p className="configuration-status">{config.displayName} · {config.environment} · Configuration: {config.testValue}</p>
    : <p className="configuration-status" role="status">Configuration service unavailable. Public match information does not require sign-in.</p>;
}
export default async function Home() {
  const result = await getHome().then(data => ({ data, error: false as const }), error => {
    console.error("home-unavailable", error instanceof Error ? error.name : "unknown");
    return { data: null, error: true as const };
  });
  const home = result.data;
  const next = home?.featuredFixture;
  return <>
    <section className="hero"><div><p className="eyebrow">North London. Every competition.</p>
      <h1 tabIndex={-1}>Arsenal this season<span className="accent">.</span></h1>
      <p className="hero-copy">The next match. The title race. Every cup run. Your season, at a glance.</p>
      {next && <Link prefetch={false} className="next-match-link" href={`/fixtures/${encodeURIComponent(next.id)}`}>
        <span className="eyebrow">{next.status === 1 ? "Live match" : "Next match"} · {home.data ? home.data.isDemo ? "Demo" : "Provider" : "Source unverified"}</span>
        <strong>{next.homeTeam} vs {next.awayTeam} →</strong><span>{next.competition.shortName} · <LocalTime value={next.kickoffUtc} /></span></Link>}
    </div><span className="hero-motto" aria-hidden="true">FORWARD<br />TOGETHER</span></section>
    {result.error ? <Unavailable retry="Retry season" /> : home && <>
      <DataNotice data={home.data} />
      <section className="season-section" aria-labelledby="competitions-heading"><div className="section-heading"><h2 id="competitions-heading">The Trophy Cabinet</h2><p>Where we stand</p></div>
        {home.competitions.length === 0 && <p className="state-panel">No competition information is available yet.</p>}
        <div className="trophy-grid">{home.competitions.map(snapshot => {
          const c = snapshot.competition;
          const arsenal = snapshot.standings.find(isArsenal);
          return <Link prefetch={false} id={`competition-${c.id}`} className={`trophy ${c.isEliminated ? "eliminated" : ""}`} key={c.id} href={`/competitions/${encodeURIComponent(c.id)}`} aria-label={`${c.name} overview`}>
            <CompetitionArt id={c.id} /><span className="trophy-content"><span className="trophy-name">{c.name}</span>
              {c.format === "knockout" ? <><span className="status">{c.isEliminated ? "Eliminated" : snapshot.progress ? "In the running" : "Progress unavailable"}</span><span className="standing">{snapshot.progress?.round ?? "Round not supplied"}</span></>
                : arsenal ? <><span className="competition-position">{arsenal.position}{ordinal(arsenal.position)} <small>· {arsenal.points} pts</small></span><span className="standing">{c.id === "CL" ? "League phase" : "League"} · {arsenal.played} played</span></>
                : <span className="standing">Standings not available</span>}
            </span><span className="card-arrow" aria-hidden="true">↗</span></Link>;
        })}</div></section>
      {next ? <section className="fixture-card" aria-label="Next Arsenal fixture"><FixtureSummary fixture={next} /><Link prefetch={false} className="text-link" href={`/fixtures/${encodeURIComponent(next.id)}`}>Match preview →</Link></section>
        : <section className="state-panel"><h2>No upcoming match</h2><p>No live or scheduled Arsenal fixture was supplied.</p></section>}
    </>}
    <AccountsUnavailable />
    <Suspense fallback={<p className="configuration-status" role="status">Loading public configuration...</p>}><Configuration /></Suspense>
  </>;
}
