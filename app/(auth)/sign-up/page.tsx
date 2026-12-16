import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/account/sign-up";
import { analyticsId, isInvite } from "@/lib/server/analytics";
import { plansOn } from "@/lib/server/billing-env";
import { resumeAuthorize } from "@/lib/server/oauth";
import { currentWorkspace, googleSignIn } from "@/lib/server/workspace";

export const metadata: Metadata = { title: "Create your account · HeatmapSEO" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SignUpPage(props: PageProps<"/sign-up">) {
  const q = await props.searchParams;
  const next = one(q.next) ?? resumeAuthorize(q) ?? undefined;
  if (await currentWorkspace()) redirect(next?.startsWith("/") && !next.startsWith("//") ? next : "/");
  return <SignUpForm google={googleSignIn()} next={next} email={one(q.email)} plans={plansOn()} analytics={isInvite(next, one(q.email)) ? undefined : analyticsId()} />;
}
