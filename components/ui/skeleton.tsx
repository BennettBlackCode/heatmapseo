/** Skeleton pieces. Shape them like the real screen so nothing jumps when data lands. */

const card = "rounded-card border border-border bg-surface";

/** One grey block with a soft sweep. */
export function Bone({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <div aria-hidden className={`sk rounded-full ${className}`} style={style} />;
}

/** Wraps a skeleton so screen readers hear "loading" once. */
export function Loading({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">Loading</span>
      {children}
    </div>
  );
}

/** The row of view switches and actions at the top right of a list page (the top bar names the page). */
export function ActionsSkeleton({ width = 160 }: { width?: number }) {
  return <Bone className="ml-auto h-11 rounded-xl" style={{ width, maxWidth: "100%" }} />;
}

/** A card with a square score block and a few text lines, like the list cards. */
export function CardSkeleton({ rows = 3, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`${card} flex gap-[18px] p-[18px] ${className}`}>
      <Bone className="size-[112px] shrink-0 rounded-inset" />
      <div className="flex min-w-0 flex-1 flex-col">
        <Bone className="h-4 w-3/5" />
        <Bone className="mt-2 h-3 w-2/5" />
        <div className="mt-auto grid gap-2 pt-3">
          {Array.from({ length: rows }, (_, i) => (
            <Bone key={i} className="h-2.5" style={{ width: `${92 - i * 14}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** A plain card with a title and lines. */
export function PanelSkeleton({ lines = 5, height, className = "" }: { lines?: number; height?: number; className?: string }) {
  return (
    <div className={`${card} p-5 sm:p-[22px] ${className}`} style={height ? { minHeight: height } : undefined}>
      <Bone className="h-5 w-[140px]" />
      <div className="mt-5 grid gap-3">
        {Array.from({ length: lines }, (_, i) => (
          <Bone key={i} className="h-3.5" style={{ width: `${[96, 82, 90, 70, 86, 64, 78][i % 7]}%` }} />
        ))}
      </div>
    </div>
  );
}

/** List page: header plus a grid of cards. */
export function ListSkeleton({ count = 4, actions, cols = "lg:grid-cols-2 2xl:grid-cols-3" }: { count?: number; actions?: number; cols?: string }) {
  return (
    <Loading>
      <ActionsSkeleton width={actions} />
      <div className={`mt-6 grid gap-[18px] ${cols}`}>
        {Array.from({ length: count }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </Loading>
  );
}

/** A setup form: title, then labelled fields. */
export function FormSkeleton({ width = 640, center = false }: { width?: number; center?: boolean }) {
  return (
    <Loading className={center ? "mx-auto" : ""}>
      <div style={{ maxWidth: width }} className={center ? "mx-auto" : ""}>
        <Bone className="h-9 w-[120px]" />
        <Bone className="mt-[26px] h-10 w-[300px] max-w-full rounded-xl" />
        <div className={`${card} mt-[22px] grid gap-6 p-5 sm:p-[22px]`}>
          {[100, 70, 85, 55].map((w, i) => (
            <div key={i}>
              <Bone className="h-3.5 w-[96px]" />
              <Bone className="mt-3 h-11 rounded-inset" style={{ width: `${w}%` }} />
            </div>
          ))}
          <div className="flex justify-end">
            <Bone className="h-10 w-[140px]" />
          </div>
        </div>
      </div>
    </Loading>
  );
}

/** A result page: back button, title, a score card beside a list card, then a wide card. */
export function ReportSkeleton({ split = "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" }: { split?: string }) {
  return (
    <Loading>
      <div className="flex items-center gap-2.5">
        <Bone className="h-9 w-[132px]" />
        <div className="flex-1" />
        <Bone className="h-9 w-[118px]" />
        <Bone className="size-9" />
      </div>
      <Bone className="mt-[26px] h-10 w-[360px] max-w-full rounded-xl" />
      <Bone className="mt-3 h-3.5 w-[220px]" />
      <div className={`mt-[22px] grid gap-[18px] ${split}`}>
        <div className={`${card} p-5 sm:p-[22px]`}>
          <Bone className="h-5 w-[110px]" />
          <Bone className="mt-4 h-12 w-[120px] rounded-xl" />
          <div className="mt-5 grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => (
              <Bone key={i} className="h-[66px] rounded-inset" />
            ))}
          </div>
          <div className="mt-5 grid gap-3">
            {[80, 65, 72].map((w, i) => (
              <Bone key={i} className="h-2.5" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
        <PanelSkeleton lines={7} />
      </div>
      <PanelSkeleton lines={6} className="mt-[18px]" />
    </Loading>
  );
}

/** Map screens: the map colour with a faint grid of points, plus the floating card or the setup side panel. */
export function MapSkeleton({ bar, panel = "float" }: { bar?: string; panel?: "float" | "side" }) {
  const dots = (
    <div className="absolute inset-0 grid place-items-center">
      <div className="grid grid-cols-7 gap-[clamp(18px,4vw,46px)]">
        {Array.from({ length: 49 }, (_, i) => (
          <span key={i} aria-hidden className="size-3.5 rounded-full bg-border-strong motion-safe:animate-[gg-pulse_1.6s_ease-in-out_infinite]" style={{ animationDelay: `${((i % 7) + Math.floor(i / 7)) * 70}ms` }} />
        ))}
      </div>
    </div>
  );
  if (panel === "side")
    return (
      <Loading className="flex h-full flex-col-reverse lg:flex-row">
        <div className="flex flex-1 flex-col gap-7 border-border bg-surface p-5 max-lg:border-t lg:w-[408px] lg:flex-none lg:border-r">
          <Bone className="h-8 w-[160px]" />
          {[88, 64, 100, 76].map((w, i) => (
            <div key={i}>
              <Bone className="h-3.5 w-[90px]" />
              <Bone className="mt-3 h-12 rounded-inset" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
        <div className="relative min-h-[40dvh] flex-1 bg-map-land">{dots}</div>
      </Loading>
    );
  return (
    <Loading className="relative h-full overflow-hidden bg-map-land">
      {dots}
      {bar && (
        <div className={`${bar} flex h-[52px] items-center gap-3 px-4`}>
          <Bone className="h-4 w-[80px]" />
          <div className="flex-1" />
          <Bone className="h-4 w-[160px]" />
          <div className="flex-1" />
          <Bone className="h-8 w-[110px] max-sm:hidden" />
        </div>
      )}
      <div className={`${card} absolute left-3 w-[348px] p-5 shadow-float max-lg:hidden ${bar ? "top-[76px]" : "top-3"}`}>
        <Bone className="h-5 w-4/5" />
        <Bone className="mt-2.5 h-3.5 w-[90px]" />
        <div className="mt-5 flex flex-wrap gap-2">
          {[96, 120, 84].map((w) => (
            <Bone key={w} className="h-8" style={{ width: w }} />
          ))}
        </div>
        <div className="mt-6 flex items-center justify-between">
          <Bone className="h-12 w-[100px] rounded-xl" />
          <Bone className="size-[88px]" />
        </div>
        <div className="mt-5 grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <Bone key={i} className="h-[62px] rounded-inset" />
          ))}
        </div>
      </div>
    </Loading>
  );
}
