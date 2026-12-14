import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "./SiteFooter";

export const NAV_LINKS = [
  { href: "/", label: "Feed" },
  { href: "/guides/mcp-tools", label: "Guides" },
  { href: "/about", label: "About" },
  { href: "/methodology", label: "Methodology" },
  { href: "/contact", label: "Contact" },
] as const;

export function SiteNav({ current }: { current?: string }) {
  return (
    <nav aria-label="Main" className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[0.72rem]">
      {NAV_LINKS.map((link) => {
        const active =
          current === link.href ||
          (link.label === "Guides" && current?.startsWith("/guides/"));
        return (
          <Link
            key={link.href}
            href={link.href}
            prefetch
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "text-signal"
                : "text-ink-dim transition-colors hover:text-signal"
            }
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function PageShell({
  current,
  eyebrow,
  title,
  intro,
  children,
}: {
  current?: string;
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-24 pt-8 sm:px-6">
      <header className="mb-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link href="/" prefetch className="flex items-center gap-3">
            <span className="relative flex h-9 w-9 items-center justify-center" aria-hidden="true">
              <span className="absolute inset-0 rounded-full border border-signal/25" />
              <span className="absolute inset-0 rounded-full border border-transparent border-t-signal/70 radar-sweep" />
              <span className="h-1.5 w-1.5 rounded-full bg-signal pulse-dot" />
            </span>
            <span className="font-mono text-xl font-semibold tracking-tight text-ink">
              GH<span className="text-signal">·</span>RADAR
            </span>
          </Link>
          <SiteNav current={current} />
        </div>
        <p className="section-label mt-10">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h1>
        <p className="mt-3 max-w-2xl text-[0.95rem] leading-relaxed text-ink-dim">{intro}</p>
      </header>
      <div className="prose-radar">{children}</div>
      <SiteFooter />
    </main>
  );
}
