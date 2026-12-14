import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { CookieChoicesButton } from "@/components/ConsentAndAds";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Privacy",
  description:
    "What data GH Radar stores, how analytics and Google AdSense cookies work, and how to control your choices.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <PageShell
      current="/privacy"
      eyebrow="Privacy"
      title="Privacy in plain words"
      intro="Last updated 14 December 2026. GH Radar is a public index of public GitHub repositories. It does not ask you to create an account."
    >
      <h2>Public repo data</h2>
      <p>
        The collector reads public GitHub repository facts through the GitHub search
        service. Stored fields include repo name, owner name, description, topics,
        language, licence, stars, forks, open issues and public dates. This data is
        stored in MongoDB and shown on the feed so you can judge a project before
        opening it on GitHub.
      </p>
      <p>
        GH Radar does not collect private repositories, private code, passwords or
        GitHub account secrets. If a repo becomes private or is deleted on GitHub,
        its stored snapshot may remain until a later collection or a correction
        request removes it.
      </p>
      <h2>Hosting and analytics</h2>
      <p>
        The site is hosted on Vercel. Vercel Analytics is used to count page views
        and understand which pages are useful. Hosting systems also process normal
        technical data such as IP address, browser type and request time so pages
        can be served safely and abuse can be limited.
      </p>
      <h2>Cookies and Google AdSense</h2>
      <p>
        GH Radar is prepared for Google AdSense. Ads stay off until an AdSense
        client id is configured and you accept ad cookies. If ads are enabled,
        Google and its partners may place and read cookies, use web beacons, or use
        IP addresses to show ads, limit repeat ads, measure results and fight fraud.
      </p>
      <p>
        Third party vendors, including Google, may use cookies to serve ads based on
        your earlier visits to this site or other sites. Google ad cookies can help
        Google and its partners show ads based on those visits. You can refuse ad
        cookies here, and you can also opt out of personalised advertising in your
        Google ad settings or through the industry opt out pages linked from there.
      </p>
      <p>
        Your consent choice is stored in your own browser storage. Use{" "}
        <CookieChoicesButton /> at any time to change it. Refusing ad cookies does
        not block the repository feed or the guides.
      </p>
      <h2>How long data is kept</h2>
      <p>
        Public repo snapshots are kept while they remain useful for discovery and
        trend review. Run records are kept so collection gaps can be checked and
        repaired. Consent choices stay in your browser until you change them or
        clear browser storage.
      </p>
      <h2>Your choices and contact</h2>
      <ul>
        <li>Refuse or accept ad cookies with the cookie choices control.</li>
        <li>Use Google ad settings to control personalised ads across sites.</li>
        <li>Ask for a correction through the <Link href="/contact" prefetch>contact page</Link>.</li>
      </ul>
      <p>
        For a privacy question, contact the builder through the{" "}
        <Link href="/contact" prefetch>contact page</Link>. Include the page or repo
        name so the record can be found.
      </p>
    </PageShell>
  );
}
