import { notFound } from "next/navigation";
import { plansOn } from "@/lib/server/billing-env";

/**
 * The privacy policy and terms are the hosted app's (Bold Slate LLC, app.heatmapseo.com), so they only exist
 * where plans apply, as on the hosted app (plansOn). A self-host answers 404 instead of publishing someone else's
 * terms. Each page calls this itself: a layout's notFound() doesn't stop its page from rendering, and the
 * page's text would still be streamed with the 404.
 */
export function hostedOnly() {
  if (!plansOn()) notFound();
}
