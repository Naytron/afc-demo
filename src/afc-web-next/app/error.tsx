"use client";
import { useEffect } from "react";
export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { console.error("page-render-failed", error.name); }, [error]);
  return <section className="state-panel"><h1>Page unavailable</h1><p role="alert">Something went wrong. Please try again.</p><button onClick={reset}>Retry page</button></section>;
}
