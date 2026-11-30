import type { Metadata } from "next";
import Link from "next/link";
import { Navigation } from "../components/interactive";
import { indexingEnabled } from "../lib/metadata";
import "../../afc-web/wwwroot/css/app.css";

export const dynamic = "force-dynamic";
export function generateMetadata(): Metadata {
  return { title: "AFC Trophy", description: "An independent Arsenal fan dashboard.",
    manifest: "/manifest.webmanifest", icons: { icon: "/icon.svg" },
    robots: { index: indexingEnabled(), follow: indexingEnabled() } };
}
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><Navigation /><a className="skip-link" href="#main-content">Skip to content</a>
    <div className="app-shell"><header><Link prefetch={false} href="/" className="brand" aria-label="AFC Trophy home">
      <svg viewBox="0 0 90 44" className="brand-cannon" aria-hidden="true" focusable="false"><path d="M12 17h57l9-5 5 7-6 7-10-4H12Z" /><circle cx="31" cy="31" r="10" /><circle cx="31" cy="31" r="3" /><path d="m18 22-9 14h10 M43 22l9 15h13" /></svg>
      <span>AFC<span className="brand-light">TROPHY</span><small>THE ARSENAL SEASON</small></span></Link>
      <span className="stage">{process.env.APP_ENVIRONMENT ?? "Local"} <span className="environment-dot" aria-hidden="true" /></span></header>
      <main id="main-content" tabIndex={-1}>{children}</main>
      <footer><span>North London. Forward together.</span><span>Independent fan demo · Not affiliated with Arsenal FC.</span><span>Club crests belong to their respective owners. Other artwork is original.</span></footer></div>
  </body></html>;
}
