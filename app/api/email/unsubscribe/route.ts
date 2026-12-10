import { getDb } from "@/lib/server/db";
import { brandOf } from "@/lib/server/email";
import { optOut, unsubscribeSig } from "@/lib/server/lifecycle";
import { appEnv } from "@/lib/server/workspace";

export const dynamic = "force-dynamic";

/** The link at the foot of a tips email. Open past the gate; the signature is the only way in. */
export async function GET(request: Request) {
  const env = appEnv();
  const url = new URL(request.url);
  const user = url.searchParams.get("u") ?? "";
  const kind = url.searchParams.get("k") ?? "";
  const sig = url.searchParams.get("s") ?? "";
  const secret = env.BETTER_AUTH_SECRET?.trim();
  const ok = !!secret && kind === "tips" && !!user && sig === (await unsubscribeSig(secret, user, kind));
  const db = ok ? await getDb() : null;
  if (db) await optOut(db, user, kind);
  const b = brandOf(env);
  const msg = db ? "You won't get these tips any more. Account and billing emails still come through." : "That link didn't work. Open Settings → Emails to change what you get.";
  return new Response(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email settings</title></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;max-width:440px;margin:80px auto;padding:0 20px;color:#18181b"><h1 style="font-size:22px">${db ? "Done" : "Hmm"}</h1><p style="font-size:15px;line-height:1.55">${msg}</p><p><a href="${b.url}/settings/emails" style="color:#18181b">Email settings</a></p></body></html>`,
    { status: db ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } },
  );
}
