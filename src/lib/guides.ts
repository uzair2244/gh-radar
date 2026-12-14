export type Guide = {
  slug: string;
  title: string;
  eyebrow: string;
  description: string;
  intro: string;
  feedHref: string;
  feedLabel: string;
  sections: { heading: string; paragraphs: string[]; bullets?: string[] }[];
};

export const GUIDES: Guide[] = [
  {
    slug: "mcp-tools",
    title: "How to judge a new MCP tool",
    eyebrow: "Guide",
    description:
      "A practical way to judge new Model Context Protocol servers and clients, with a live feed of fresh MCP repos from GH Radar.",
    intro:
      "Model Context Protocol tools connect an AI assistant to files, databases, browsers and business systems. New servers appear every day. Some are careful pieces of engineering. Some are a thin wrapper with a bold README. This guide shows what to check before you trust one with real work.",
    feedHref: "/?topic=mcp&sort=potential",
    feedLabel: "See fresh MCP repos in the feed",
    sections: [
      {
        heading: "Start with the job, not the demo",
        paragraphs: [
          "A useful MCP server does one clear job and says so in plain words. It should name the system it connects to, the actions it can take, and the actions it refuses to take. Vague promises about powering your workflow tell you nothing. Look for a short list of tools with clear names, clear inputs and clear outputs.",
          "Check who the tool is for. A server built for local coding help has different risks from a server built for customer records. If the README cannot say who should use it, the design is probably not finished.",
        ],
      },
      {
        heading: "Read the permission story",
        paragraphs: [
          "An MCP server can act with your keys and your files. That makes permission design the most important part of the review. Good projects ask for the smallest access that can do the job, keep secrets in environment variables, and never print tokens into logs.",
        ],
        bullets: [
          "Read only access is the default where reading is enough.",
          "Write actions are named clearly and can be turned off.",
          "The project explains where data goes and what is stored.",
          "There is a safe local test path that needs no production key.",
        ],
      },
      {
        heading: "Look for signs of real use",
        paragraphs: [
          "Stars help, but forks and recent commits tell a deeper story. A fork means someone wanted to build on the work. Recent commits mean the owner is still fixing problems. Open issues are not a bad sign by themselves. A calm reply from the owner is a good sign. Silence on a safety question is not.",
          "In the GH Radar feed, sort by potential to see adoption and recent activity together. Then open the repo and read the licence, the install steps and the last few commits before you run anything.",
        ],
      },
      {
        heading: "A simple trial plan",
        paragraphs: [
          "Try a new MCP tool on sample data first. Give it a narrow folder or a test account. Ask it to do one read task and one small write task. Watch what it asks for, what it logs and how it fails. Only then connect it to work that matters.",
        ],
      },
    ],
  },
  {
    slug: "cli-tools",
    title: "How to judge a new command line tool",
    eyebrow: "Guide",
    description:
      "What makes a new command line tool worth installing, plus a live feed of fresh CLI repos from GH Radar.",
    intro:
      "A good command line tool earns its place by saving time every week. A weak one adds a new syntax to learn and then breaks on the first odd file name. New CLI projects appear daily, so a short review habit saves hours.",
    feedHref: "/?topic=cli&sort=potential",
    feedLabel: "See fresh CLI repos in the feed",
    sections: [
      {
        heading: "The first five minutes decide a lot",
        paragraphs: [
          "Install steps should be short and honest about what they need. The help text should teach the main task without sending you to a website. Error messages should say what went wrong and what to try next. If the first run needs a long config file for a simple job, the tool is asking too much.",
        ],
        bullets: [
          "One clear install path for each system it claims to support.",
          "Help text with real examples, not only flag names.",
          "Sensible defaults, with flags for the rare cases.",
          "Exit codes that scripts can trust.",
        ],
      },
      {
        heading: "Check how it treats your files",
        paragraphs: [
          "Tools that rename, move or delete files need extra care. Look for a preview mode, a backup habit, or at least a clear warning before a destructive step. A tool that changes files in silence is a risk, however fast it claims to be.",
          "Also check output shape. Human friendly tables are nice in a terminal. Stable plain output or JSON matters when you put the tool inside a script. The best tools offer both and keep them separate.",
        ],
      },
      {
        heading: "Speed claims need proof",
        paragraphs: [
          "Many new CLI tools promise to be faster than a classic tool. Ask faster at what, on which files, and compared with which version. A small benchmark script in the repo is worth more than a bold claim in the README. Try the tool on your own largest real folder before you believe the chart.",
        ],
      },
      {
        heading: "Adoption signals in the feed",
        paragraphs: [
          "In GH Radar, combine the CLI topic with a language you trust and sort by potential. Then check forks, recent commits and issue replies. A young tool with steady fixes often beats a loud launch with no follow up.",
        ],
      },
    ],
  },
  {
    slug: "llm-tools",
    title: "How to judge a new LLM tool",
    eyebrow: "Guide",
    description:
      "A calm review method for new large language model tools, with a live feed of fresh LLM repos from GH Radar.",
    intro:
      "Large language model tools move fast, and their READMEs move faster. The gap between a demo and a dependable tool is where most teams lose time. This guide gives a steady way to judge a new project before it touches your product or your data.",
    feedHref: "/?topic=llm&sort=potential",
    feedLabel: "See fresh LLM repos in the feed",
    sections: [
      {
        heading: "Name the exact task",
        paragraphs: [
          "Good tools solve a named task such as document search, code review, data extraction or support replies. Weak tools promise general intelligence for every team. Ask what input goes in, what output comes out, and how you would know the output is wrong. If nobody can describe failure, nobody has tested the tool properly.",
        ],
      },
      {
        heading: "Follow the data",
        paragraphs: [
          "Read where prompts and documents are sent, which model provider is used, and what is stored after the call. Check whether keys stay on your machine or pass through a hosted service. For private data, local model support or a clear data promise matters more than a clever interface.",
        ],
        bullets: [
          "The provider and model can be changed without a rewrite.",
          "Costs are visible before a large run starts.",
          "Logs can be turned off or kept free of private text.",
          "Sample data lets you test without real customer records.",
        ],
      },
      {
        heading: "Look for evaluation, not only examples",
        paragraphs: [
          "Examples show the best case. Evaluation shows the average case. Look for a test set, a scoring method, or at least a list of known limits. A project that admits where it fails is easier to trust than one that claims perfect answers.",
          "Try the tool on ten real cases from your own work. Include one messy case and one case with missing data. Judge the output by hand before you scale anything.",
        ],
      },
      {
        heading: "Use the feed with a filter",
        paragraphs: [
          "GH Radar can narrow the LLM topic by language and licence. Sort by potential for adoption and recent activity, then read the evaluation notes and the data story in the repo. That order keeps hype from making the decision for you.",
        ],
      },
    ],
  },
  {
    slug: "automation-tools",
    title: "How to judge a new automation tool",
    eyebrow: "Guide",
    description:
      "How to review new automation tools for safety and value, with a live feed of fresh automation repos from GH Radar.",
    intro:
      "Automation saves time when it is boring and predictable. It costs time when it acts in silence, retries without limit, or hides its mistakes. New automation projects need a safety review before they get access to real accounts.",
    feedHref: "/?topic=automation&sort=potential",
    feedLabel: "See fresh automation repos in the feed",
    sections: [
      {
        heading: "Start with the blast radius",
        paragraphs: [
          "Ask what the tool can touch on its worst day. Sending one draft email is a small risk. Changing billing records is not. Good projects let you start with read access, add one write action at a time, and turn each action off without removing the whole tool.",
        ],
        bullets: [
          "A preview or dry run mode shows planned actions first.",
          "Every run leaves a clear log that a human can read.",
          "Retries stop after a small number of attempts.",
          "Secrets live outside the code and outside the logs.",
        ],
      },
      {
        heading: "Check the failure story",
        paragraphs: [
          "Automation fails in dull ways. A site changes shape. A token expires. A file arrives late. The tool should pause, explain, and wait for a human instead of guessing. Look for tests around failure, not only tests around success.",
          "Also check scheduling. A tool that runs on a timer needs overlap protection, so two runs cannot fight over the same records. It should also make the last run easy to inspect.",
        ],
      },
      {
        heading: "Value must beat upkeep",
        paragraphs: [
          "Count the minutes saved each week, then subtract the minutes spent fixing the automation. A script that saves ten minutes and breaks twice a month is a hobby, not a system. Prefer tools with a narrow job, plain logs and few moving parts.",
        ],
      },
      {
        heading: "Review fresh projects in order",
        paragraphs: [
          "Open the automation feed, sort by potential, and check licence, forks and recent commits. Then read the permission and logging sections of the README. Trial the tool on sample data before it earns real access.",
        ],
      },
    ],
  },
];

export function guideBySlug(slug: string): Guide | undefined {
  return GUIDES.find((guide) => guide.slug === slug);
}
