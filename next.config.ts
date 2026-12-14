import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components (cacheComponents/partialPrefetching) is off on purpose:
  // it hangs on Cloudflare Workers (setTimeout semantics). Revisit when OpenNext supports it.
  // Shared scan pages are private-by-link: keep them out of search engines everywhere they're served.
  // Share pages may be framed anywhere (client portals, GoHighLevel, Looker Studio); nothing else may be framed at all.
  async headers() {
    return [
      // The app is all behind sign-in: no page of it belongs in a search engine (see robotsTxt in lib/server/gate.ts).
      { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/((?!share/).*)", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }, { key: "Content-Security-Policy", value: "frame-ancestors 'self'" }] },
      { source: "/share/:token", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Content-Security-Policy", value: "frame-ancestors *" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Remote bindings (the EMAIL binding is `remote` in wrangler.jsonc) need a Cloudflare login. Without an account
// set, `pnpm dev` runs fully local: D1 on disk, and email links printed in the terminal.
const remoteBindings = !!(process.env.CLOUDFLARE_ACCOUNT_ID || process.env.CLOUDFLARE_API_TOKEN);
import("@opennextjs/cloudflare").then((m) => m.initOpenNextCloudflareForDev({ remoteBindings }));
