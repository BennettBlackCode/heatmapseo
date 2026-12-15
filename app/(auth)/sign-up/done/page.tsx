import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpDone } from "@/components/account/sign-up-done";
import { analyticsId } from "@/lib/server/analytics";

export const metadata: Metadata = { title: "Create your account · HeatmapSEO" };
export const dynamic = "force-dynamic";

/** Where Google sends a brand-new account: it's counted, then goes on to `next`. Returning users never come here. */
export default async function SignUpDonePage(props: PageProps<"/sign-up/done">) {
  const { next: asked } = await props.searchParams;
  const next = Array.isArray(asked) ? asked[0] : asked;
  const to = next && /^\/(?![/\\])/.test(next) ? next : "/";
  const id = analyticsId();
  if (!id) redirect(to);
  return <SignUpDone id={id} to={to} />;
}
