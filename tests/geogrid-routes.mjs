// Run the real route handlers against the in-memory D1 database. Only the
// signed-in workspace and Cloudflare bindings are supplied by this fixture.
import { registerHooks } from "node:module";

let workspace;
export const signIn = (ws) => { workspace = ws; };
export const apiWorkspace = async () => workspace;
export const getCloudflareContext = () => ({ env: { DB: workspace.db } });

const hooks = registerHooks({
  resolve(name, context, resolve) {
    if (name === "@/lib/server/workspace" || name === "@opennextjs/cloudflare") return { url: import.meta.url, shortCircuit: true };
    return resolve(name, context);
  },
});
export const routes = Promise.all([
  import("../app/api/geogrid/scans/route.ts"),
  import("../app/api/geogrid/scans/[id]/route.ts"),
  import("../app/api/geogrid/rank/route.ts"),
  import("../app/api/geogrid/schedules/route.ts"),
]).finally(() => hooks.deregister());
