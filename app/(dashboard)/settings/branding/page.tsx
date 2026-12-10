import { permanentRedirect } from "next/navigation";

/** Old address: kept so saved links still land. */
export default function Moved() {
  permanentRedirect("/settings/whitelabel");
}
