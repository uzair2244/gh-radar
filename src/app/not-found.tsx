import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-2xl flex-col items-center justify-center px-4 text-center">
      <p className="section-label">GH Radar</p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">Page not found</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-dim">
        That page does not exist. The repository feed and guides are still here.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/" prefetch className="rounded-lg bg-signal px-4 py-2 text-sm font-medium text-void transition-opacity hover:opacity-90">
          Open the feed
        </Link>
        <Link href="/about" prefetch className="rounded-lg border border-edge px-4 py-2 text-sm text-ink-dim transition-colors hover:border-signal/50 hover:text-signal">
          About GH Radar
        </Link>
      </div>
    </main>
  );
}
