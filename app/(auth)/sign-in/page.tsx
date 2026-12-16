import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/account/sign-in";
import { analyticsId, isInvite } from "@/lib/server/analytics";
import { resumeAuthorize } from "@/lib/server/oauth";
import { currentWorkspace, googleSignIn } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Sign in · HeatmapSEO" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SignInPage(props: PageProps<"/sign-in">) {
  const q = await props.searchParams;
  const next = one(q.next) ?? resumeAuthorize(q) ?? undefined;
  if (await currentWorkspace()) redirect(next?.startsWith("/") && !next.startsWith("//") ? next : "/");
  return <SignInForm google={googleSignIn()} next={next} error={one(q.error)} reset={one(q.reset) === "1"} count={!isInvite(next) && !!analyticsId()} />;
}
