import { LinkBreak } from "@phosphor-icons/react/dist/ssr";

/** The portal link while the agency has it switched off. Says nothing about the client. */
export function PortalOff() {
  return (
    <div className="grid min-h-dvh place-items-center p-8 text-center">
      <div className="max-w-[320px]">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-chip">
          <LinkBreak weight="bold" className="size-5" />
        </div>
        <h1 className="mt-4 text-h2 font-semibold">This report is off</h1>
        <p className="mt-1.5 text-small leading-[1.5] text-fg-muted">Ask whoever sent it to turn it back on.</p>
      </div>
    </div>
  );
}
