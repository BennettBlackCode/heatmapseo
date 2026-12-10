import type { Metadata } from "next";
import { ClientView, type Tab } from "@/components/clients/client-view";

/** Kept here, not imported: values exported from a client module can't be read on the server. */
const TABS: Tab[] = ["heatmaps", "ai", "audits", "citations", "settings"];

export const metadata: Metadata = { title: "Client · HeatmapSEO" };

/** The id is a business id ("ChIJ…", "cid:…", "mock:…"), encoded in the link. */
function decoded(id: string) {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

export default async function ClientPage(props: PageProps<"/clients/[id]">) {
  const { id } = await props.params;
  const { tab } = await props.searchParams;
  const initialTab = TABS.includes(tab as Tab) ? (tab as Tab) : undefined;
  return <ClientView key={id} id={decoded(id)} initialTab={initialTab} />;
}
