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
        <li>Star and fork counts are a snapshot from collection time and grow stale.</li>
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
