export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-[1500px] px-4 pb-24 pt-8 sm:px-6 lg:px-10" aria-label="Loading">
      <div className="mb-9 flex items-center gap-3">
        <span className="relative flex h-9 w-9 items-center justify-center" aria-hidden="true">
          <span className="absolute inset-0 rounded-full border border-signal/25" />
          <span className="absolute inset-0 rounded-full border border-transparent border-t-signal/70 radar-sweep" />
          <span className="h-1.5 w-1.5 rounded-full bg-signal pulse-dot" />
        </span>
        <div>
          <p className="font-mono text-xl font-semibold tracking-tight text-ink">
            GH<span className="text-signal">·</span>RADAR
          </p>
          <p className="text-[0.78rem] text-ink-dim">Loading the latest repos…</p>
        </div>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="stat-tile animate-pulse">
            <b>&nbsp;</b>
            <span>&nbsp;</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="panel hidden h-96 animate-pulse lg:block" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="panel h-48 animate-pulse p-4">
              <div className="h-4 w-2/3 rounded bg-white/10" />
              <div className="mt-4 h-3 w-full rounded bg-white/5" />
              <div className="mt-2 h-3 w-5/6 rounded bg-white/5" />
              <div className="mt-8 h-3 w-1/2 rounded bg-white/5" />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
