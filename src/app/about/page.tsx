import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { About } from "@/components/SiteFooter";
import { GUIDES } from "@/lib/guides";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "About GH Radar",
  description:
    "GH Radar finds new open source developer tools on GitHub each day and helps developers judge what is worth a closer look.",
  path: "/about",
});

export default function AboutPage() {
  return (
    <PageShell
      current="/about"
      eyebrow="About"
      title="A daily radar for new developer tools"
      intro="GH Radar watches newly created public GitHub repositories, keeps the ones that look like real developer tooling, and ranks them with a clear signal score."
    >
      <h2>Why this exists</h2>
      <p>
        Most useful tools appear before anyone writes about them. They arrive in a
        flood of homework projects, mirrors and empty repos. GH Radar filters that
        flood by licence and topic, then lets you narrow by language, licence,
        topic, stars and creation date.
      </p>
      <p>
        The aim is simple. Spend less time searching, and more time judging the
        few projects that could actually help your work.
      </p>
      <h2>What you can do here</h2>
      <ul>
        <li>Browse the <Link href="/" prefetch>repository feed</Link> and sort by stars, potential, forks, recency, listing date or growth since listing.</li>
        <li>Check the Spotted Early section to see repos GH Radar listed while they were still small.</li>
        <li>Read the <Link href="/methodology" prefetch>methodology</Link> to see how collection and scoring work.</li>
        <li>Use the guides below before you install or trust a new tool.</li>
      </ul>
      <h2>Guides</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {GUIDES.map((guide) => (
          <Link key={guide.slug} href={`/guides/${guide.slug}`} prefetch className="panel panel-hover guide-card">
            <span className="section-label">{guide.eyebrow}</span>
            <span className="mt-1 block text-base font-medium text-ink">{guide.title}</span>
            <span className="mt-1 block text-[0.82rem] leading-relaxed text-ink-dim">{guide.description}</span>
          </Link>
        ))}
      </div>
      <About />
    </PageShell>
  );
}
