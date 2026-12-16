export function LearningSkeleton() {
  return (
    <div role="status" className="grid min-w-0 gap-3">
      <span className="sr-only">正在加载学情</span>
      <div aria-hidden="true" className="grid gap-3 motion-safe:animate-pulse">
        <div className="surface grid grid-cols-3 gap-3 p-4">
          {[0, 1, 2].map(i => <div className="h-11 rounded bg-steel/10" key={i} />)}
        </div>
        <div className="surface divide-y divide-ink-950/10">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="flex items-center justify-between gap-3 p-4">
              <div className="grid flex-1 gap-2">
                <div className="h-4 w-1/2 rounded bg-steel/10" />
                <div className="h-3 w-3/4 rounded bg-steel/10" />
              </div>
              <div className="h-8 w-1/5 rounded bg-steel/10" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
