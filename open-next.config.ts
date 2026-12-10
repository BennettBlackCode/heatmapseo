import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// No incremental cache yet: the dashboard is dynamic. Add R2/KV caching later if needed.
export default defineCloudflareConfig({});
