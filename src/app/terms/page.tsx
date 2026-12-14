import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Terms",
  description:
    "Terms for using GH Radar, including accuracy limits, GitHub source attribution and licence ownership.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <PageShell
      current="/terms"
      eyebrow="Terms"
      title="Terms of use"
      intro="Last updated 14 December 2026. By using GH Radar you accept these terms. If you do not accept them, please do not use the site."
    >
      <h2>What GH Radar is</h2>
      <p>
        GH Radar is a discovery index for public GitHub repositories. It collects
        public facts, groups them by topic and licence, and links you to the source
        repo on GitHub. It is not a code host, a security audit, or a promise that a
        project is safe or fit for your purpose.
      </p>
      <h2>Accuracy</h2>
      <p>
        Public facts change quickly. Stars, forks, issues and descriptions are a
        snapshot and may be stale or incomplete. GitHub search can also miss repos
        when its service is under load. Check the source repo before you rely on
        any number, claim or licence shown here.
      </p>
      <h2>Source and ownership</h2>
      <p>
        Repository names, descriptions and project content belong to their owners.
        Licence rights stay with each repo owner and its contributors. GH Radar
        does not claim ownership of listed projects and does not grant you rights
        beyond the licence stated in the source repo.
      </p>
      <p>
        GitHub is the source of the public repo data. GitHub names and marks belong
        to GitHub. GH Radar is an independent index and is not endorsed by GitHub
        or Google.
      </p>
      <h2>No warranty</h2>
      <p>
        The site is provided as is, without warranty of accuracy, availability or
        fitness for a purpose. To the extent the law allows, the builder is not
        liable for loss caused by reliance on a listing, a score, or a linked repo.
        Your decision to install or run third party code is your own, so review it
        first.
      </p>
      <h2>Acceptable use</h2>
      <ul>
        <li>Do not scrape the site in a way that harms availability for others.</li>
        <li>Do not present GH Radar scores as a security or quality guarantee.</li>
        <li>Do not use the site to break the law or the rules of GitHub.</li>
        <li>Respect each repo licence when you copy, change or share code.</li>
      </ul>
      <p>
        Privacy detail lives on the <Link href="/privacy" prefetch>privacy page</Link>.
        Corrections belong on the <Link href="/contact" prefetch>contact page</Link>.
      </p>
    </PageShell>
  );
}
