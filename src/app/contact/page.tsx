import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { PROFILE } from "@/components/SiteFooter";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Contact",
  description: "How to contact the builder of GH Radar about corrections, privacy questions or the daily collection.",
  path: "/contact",
});

export default function ContactPage() {
  return (
    <PageShell
      current="/contact"
      eyebrow="Contact"
      title="Talk to the builder"
      intro="GH Radar is built and run by Muhammad Uzair Shahid Rao. The fastest contact route is LinkedIn."
    >
      <h2>LinkedIn</h2>
      <p>
        Send a message to{" "}
        <a href={PROFILE.linkedin} target="_blank" rel="noreferrer noopener">
          {PROFILE.name} on LinkedIn
        </a>
        . Please include the repo name or page link when you report a problem, so the
        issue can be checked quickly.
      </p>
      <h2>Good reasons to write</h2>
      <ul>
        <li>A repo is listed with wrong public facts.</li>
        <li>You have a privacy question about data shown on this site.</li>
        <li>The daily collection looks stale or incomplete.</li>
        <li>You want a topic or guide covered in more depth.</li>
      </ul>
      <p>
        Repo owners keep full control of their projects on GitHub. GH Radar only
        links to public repo pages and shows public facts. Read the{" "}
        <Link href="/terms" prefetch>terms</Link> and{" "}
        <Link href="/privacy" prefetch>privacy page</Link> for detail.
      </p>
    </PageShell>
  );
}
