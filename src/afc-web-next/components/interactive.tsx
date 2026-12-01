"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

const subscribe = () => () => {};
export function LocalTime({ value }: { value: string }) {
  const local = useSyncExternalStore(subscribe, () => true, () => false);
  const date = new Date(value);
  const minutes = local ? -date.getTimezoneOffset() : 0;
  const offset = `${minutes < 0 ? "-" : "+"}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0")}:${String(Math.abs(minutes) % 60).padStart(2, "0")}`;
  const text = local ? new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
    hour12: true,
  }).format(date).replace(/\b(am|pm)\b/g, value => value.toUpperCase())
    : date.toISOString().slice(0, 16).replace("T", " ");
  return <><time dateTime={value}>{text}</time> <span>· {local ? "your local time" : "UTC time"} (UTC{offset})</span></>;
}

export function Retry({ label }: { label: string }) {
  return <button onClick={() => window.location.reload()}>{label}</button>;
}

let returning = false;
let context: { id: string; y: number } | null = null;
export function Navigation() {
  const pathname = usePathname();
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const card = event.target.closest("a.trophy");
      if (card && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        context = { id: card.id, y: window.scrollY };
      }
      if (event.target.closest(".skip-link")) {
        event.preventDefault();
        document.querySelector<HTMLElement>("main")?.focus();
        document.querySelector("main")?.scrollIntoView();
      }
    };
    const pop = () => { returning = true; };
    document.addEventListener("click", click);
    window.addEventListener("popstate", pop);
    return () => { document.removeEventListener("click", click); window.removeEventListener("popstate", pop); };
  }, []);
  useEffect(() => {
    if (pathname === "/") {
      const target = returning && context;
      const frame = requestAnimationFrame(() => {
        if (target) {
          document.getElementById(target.id)?.focus({ preventScroll: true });
          window.scrollTo({ top: target.y, behavior: "instant" });
        } else {
          document.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
        }
      });
      returning = false;
      return () => cancelAnimationFrame(frame);
    }
    returning = false;
  }, [pathname]);
  return null;
}
