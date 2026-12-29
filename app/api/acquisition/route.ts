import { publicEvent } from "@/lib/server/acquisition";
import { captureFor } from "@/lib/server/posthog";

/** A small, write-only beacon. No preflight or access to the response is needed by the marketing site. */
export async function POST(request: Request) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  try {
    const length = Number(request.headers.get("content-length"));
    const capture = captureFor(request);
    if (capture && length > 0 && length <= 2048 && request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
      const parsed = publicEvent(request, await request.text());
      if (parsed) {
        capture(parsed.record);
        headers.set("Set-Cookie", parsed.cookie);
      }
    }
  } catch {
    console.warn("[analytics] Skipped acquisition beacon");
  }
  return new Response(null, { status: 204, headers });
}
