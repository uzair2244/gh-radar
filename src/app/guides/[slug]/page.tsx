import Link from "next/link";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/PageShell";
import { AdSlot } from "@/components/ConsentAndAds";
import { GUIDES, guideBySlug } from "@/lib/guides";
import { pageMetadata } from "@/lib/site";

export function generateStaticParams() {
  return GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = guideBySlug(slug);
  if (!guide) return {};
  return pageMetadata({
    title: guide.title,
    description: guide.description,
    path: `/guides/${guide.slug}`,
  });
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = guideBySlug(slug);
  if (!guide) notFound();

  const others = GUIDES.filter((item) => item.slug !== guide.slug);

  return (
    <PageShell
      current={`/guides/${guide.slug}`}
      eyebrow={guide.eyebrow}
      title={guide.title}
      intro={guide.intro}
    >
      <p>
        <Link href={guide.feedHref} prefetch>
          {guide.feedLabel}
        </Link>
      </p>
      {guide.sections.map((section, index) => (
        <section key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.bullets && (
            <ul>
              {section.bullets.map((bullet) => (
                <li key={bullet}>{bullet}</li>
              ))}
            </ul>
          )}
          {index === 1 && (
            <AdSlot slotId={process.env.NEXT_PUBLIC_ADSENSE_SLOT_GUIDE} />
          )}
        </section>
      ))}
      <h2>More guides</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {others.map((item) => (
          <Link key={item.slug} href={`/guides/${item.slug}`} prefetch className="panel panel-hover guide-card">
            <span className="block text-sm font-medium text-ink">{item.title}</span>
            <span className="mt-1 block text-[0.8rem] leading-relaxed text-ink-dim">{item.description}</span>
          </Link>
        ))}
      </div>
      <p className="mt-6">
        Collection detail lives on the <Link href="/methodology" prefetch>methodology page</Link>.
      </p>
    </PageShell>
  );
}
