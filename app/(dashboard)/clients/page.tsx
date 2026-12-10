import type { Metadata } from "next";
import { ClientList, type ClientsView } from "@/components/clients/client-list";

export const metadata: Metadata = { title: "Clients · HeatmapSEO" };

const VIEWS: ClientsView[] = ["cards", "table", "map"];

export default async function ClientsPage(props: PageProps<"/clients">) {
  const { view } = await props.searchParams;
  return <ClientList view={VIEWS.find((v) => v === view) ?? "cards"} />;
}
