import Link from "next/link";
import { PageShell } from "@/components/PageShell";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Methodology",
  description:
    "How GH Radar collects new GitHub repositories each day, which topics and licences it keeps, and how the potential score is built.",
  path: "/methodology",
});

export default function MethodologyPage() {
  return (
    <PageShell
      current="/methodology"
      eyebrow="Methodology"
      title="How collection and scoring work"
      intro="This page explains the daily collection in plain words, including its limits. A clear method matters more than a clever score."
    >
      <h2>Daily collection</h2>
      <p>
        Once a day, a scheduled collector asks the public GitHub search service for
        repositories created on the previous UTC day. It searches by developer tool
        topics such as MCP, CLI, LLM, automation, SDK and terminal tools. It then
        keeps repos with a recognised open source licence.
      </p>
      <p>
        Busy topics are split into smaller time slices so a single search does not
        hit the GitHub result cap. If GitHub reports an incomplete search, the
        collector retries and queues any remaining gap for the next run. Each repo
        is stored once, with public facts such as name, description, topics,
        language, licence, stars, forks and dates.
      </p>
      <h2>Listing dates and growth</h2>
      <p>
        Every card shows two dates. The created date is when the repo appeared
        on GitHub. The listed date is when GH Radar first stored it. On
        listing day the star and fork counts are frozen as a baseline, and
        that baseline never changes afterwards. Growth since listing is the
        current star count compared with that frozen starting count.
      </p>
      <p>
        A small number of older records were captured more than once before
        baselines existed. For those, the card says tracked from a date
        instead of spotted at listing, because only the later count can be
        proven. Growth since listing sorting uses listing baselines only.
      </p>
      <h2>Keeping old repos current</h2>
      <p>
        Listed repos are refreshed after discovery. Repos with 100 or more
        stars refresh daily. Repos with 10 to 99 stars refresh every three
        days. The rest rotate through a weekly cycle. A daily sweep also
        checks the most starred recent repos in each watched topic, so a
        sudden breakout is picked up quickly. Renamed repos keep their
        history. Repos that leave public view are marked unavailable and
        their listing record stays.
      </p>
      <h2>What is kept out</h2>
      <ul>
        <li>Private repositories are never collected.</li>
        <li>Forks are excluded by GitHub search unless a repo is also an original match.</li>
        <li>Repos without a recognised open source licence are filtered out.</li>
        <li>Topics outside the watched developer tool set are not collected.</li>
      </ul>
      <h2>The potential score</h2>
      <p>
        Every repo carries a potential score. It combines stars and forks on a log
        scale, so one huge repo cannot flatten the rest. Forks carry their own
        weight because they show adoption. Small bonuses cover recent pushes, a
        healthy original repo, a real description and depth of topic match.
      </p>
      <p>
        Age is left out on purpose. Repos in a daily window share a similar age, so
        a growth rate would mostly repeat the star count. The score is a sorting
        aid, not a promise about quality or safety.
      </p>
      <h2>Limits you should know</h2>
      <ul>
        <li>GitHub search can return incomplete results under load, so a small number of repos may be missing.</li>
        <li>Star and fork counts refresh on the cycle above, so a quiet repo can be up to a week behind GitHub.</li>
        <li>A high score does not review code, security or licence fit for your use.</li>
        <li>Always read the repo, its licence and its recent commits before you depend on it.</li>
      </ul>
      <p>
        Questions about the method belong on the <Link href="/contact" prefetch>contact page</Link>.
        Data handling is covered on the <Link href="/privacy" prefetch>privacy page</Link>.
      </p>
    </PageShell>
  );
}
