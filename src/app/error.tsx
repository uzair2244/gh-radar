"use client";

import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-2xl flex-col items-center justify-center px-4 text-center">
      <p className="section-label">GH Radar</p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">The feed could not load</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-dim">
        The data service did not answer. Your filters are safe in the address bar.
        Try again in a moment.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={reset}
          className="rounded-lg bg-signal px-4 py-2 text-sm font-medium text-void transition-opacity hover:opacity-90"
        >
          Try again
        </button>
        <Link
          href="/guides/mcp-tools"
          prefetch
          className="rounded-lg border border-edge px-4 py-2 text-sm text-ink-dim transition-colors hover:border-signal/50 hover:text-signal"
        >
          Read a guide
        </Link>
      </div>
    </main>
  );
}
