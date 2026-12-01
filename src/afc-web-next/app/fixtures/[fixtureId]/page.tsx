import Link from "next/link";
import { notFound } from "next/navigation";
import { getFixture } from "../../../lib/api";
import { ApiError } from "../../../lib/http";
import { pageMetadata } from "../../../lib/metadata";
import { BackLink, DataNotice, FixtureSummary, Unavailable } from "../../../components/football";

type Props = { params: Promise<{ fixtureId: string }> };
export async function generateMetadata({ params }: Props) {
  const { fixtureId } = await params;
  const detail = await getFixture(fixtureId).catch(() => null);
  return pageMetadata(detail ? `${detail.fixture.homeTeam} vs ${detail.fixture.awayTeam}` : "Match centre",
    "Fixture details and source information. An independent Arsenal fan site.", `/fixtures/${encodeURIComponent(fixtureId)}`, detail?.data.isDemo === false);
}
export default async function Match({ params }: Props) {
  const { fixtureId } = await params;
  const detail = await getFixture(fixtureId).catch(error => {
    if (error instanceof ApiError && error.status === 404) notFound();
    console.error("fixture-unavailable", error instanceof Error ? error.name : "unknown");
    return null;
  });
  if (!detail) return <><BackLink /><Unavailable retry="Retry match" /></>;
  return <><BackLink>Season dashboard</BackLink><section className="competition-header"><div><p className="eyebrow">The next ninety minutes</p><h1>Match centre</h1></div></section>
    <DataNotice data={detail.data} /><section className="fixture-card match-detail" aria-label="Match information"><FixtureSummary fixture={detail.fixture} />
      <p className="venue">{detail.fixture.venue ?? "Venue not supplied by the source"}</p><Link prefetch={false} className="text-link" href={`/competitions/${encodeURIComponent(detail.fixture.competition.id)}`}>Explore {detail.fixture.competition.name} →</Link></section>
    <section className="state-panel"><h2>The team sheet</h2><p>Lineups and match statistics aren&apos;t available in this demo. No live match updates or notifications are being delivered.</p></section></>;
}
