import type { Metadata } from "next";
import { ResetForm } from "@/components/account/password";

export const metadata: Metadata = { title: "Choose a new password · HeatmapSEO" };
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ResetPage(props: PageProps<"/reset-password">) {
  const q = await props.searchParams;
  return <ResetForm token={one(q.token)} error={one(q.error)} />;
}
