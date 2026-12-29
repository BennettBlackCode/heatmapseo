/**
 * Accounts: Better Auth on D1.
 *
 *   sign-in     email + password (verified email required), or Google when
 *               GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are set
 *   sessions    a cookie, checked against the `session` table
 *   workspaces  Better Auth's organization plugin. Every user has one (made on
 *               first visit, see ./tenant.ts ensureWorkspace); owners and admins
 *               invite people by email, up to the plan's seats, and pending
 *               invitations hold a seat. Users can't make extra workspaces:
 *               each one would come with its own free scans.
 *   MCP sign-in Better Auth's OAuth provider plugin, so Claude and ChatGPT can
 *               connect without an API key (./oauth.ts, and /connect for consent)
 *
 * Built once per isolate per database binding. The base URL is BETTER_AUTH_URL,
 * and requests on its host, the workers.dev host or localhost are accepted too,
 * so the dev URL and `next dev` work with the same config.
 *
 * No Next.js imports: tests build it against an in-memory database.
 */
import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { APIError, getOAuthState } from "better-auth/api";
import { organization } from "better-auth/plugins/organization";
import type { D1 } from "./d1";
import { brandOf, emailSender, invitation, resetPassword, verifyEmail, type EmailEnv } from "./email";
import { rulesFor, seatRefusal } from "./entitlements";
import { appOrigin, disconnectUser, hashToken, mcpResource, OAUTH_SCOPES, REFRESH_PREFIX, TOKEN_PREFIX } from "./oauth";
import { ensureWorkspace, orgPlan, roleIn, seatsInUse } from "./tenant";
import { siteOrigins } from "./site-origins";

export interface AuthEnv extends EmailEnv {
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  /** The marketing site, allowed to sign out (and check the session) from its pages. */
  SITE_ORIGINS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  onSignup?: (request: Request, userId: string, method: "email" | "google") => void;
}

/** Hosts sessions are issued on, besides BETTER_AUTH_URL's. */
const DEV_HOSTS = ["localhost:*", "127.0.0.1:*", "heatmapseo.*.workers.dev", "app.heatmapseo.com"];

export const googleEnabled = (env: AuthEnv) => !!(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());

function hostOf(url: string | undefined) {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

/**
 * The workspace an app would be connected to, and whether this person may connect it: the one they have open,
 * or their first. Owners and admins only, as with API keys.
 */
export async function connectTarget(db: D1, user: { id: string; name?: string | null; email: string }, activeOrgId: string | null | undefined): Promise<{ orgId: string; allowed: boolean }> {
  let orgId = activeOrgId ?? null;
  let role = orgId ? await roleIn(db, user.id, orgId) : null;
  if (!orgId || !role) {
    orgId = await ensureWorkspace(db, user);
    role = await roleIn(db, user.id, orgId);
  }
  return { orgId, allowed: role === "owner" || role === "admin" };
}

const activeOrg = (session: object) => (session as { activeOrganizationId?: string | null }).activeOrganizationId;

/** The provider's own client management. Apps register themselves and are managed in Settings, so none of it is served. */
const UNUSED_OAUTH = ["create-client", "get-client", "public-client", "public-client-prelogin", "get-clients", "update-client", "client/rotate-secret", "client/rotate-keys", "delete-client", "get-consent", "get-consents", "update-consent", "delete-consent", "userinfo", "introspect", "end-session", "end-session/confirm"].map((p) => `/oauth2/${p}`);

export function authOptions(db: D1, env: AuthEnv) {
  const mail = emailSender(env);
  const brand = brandOf(env);
  const base = env.BETTER_AUTH_URL?.trim() || undefined;
  const allowedHosts = [...new Set([hostOf(base), ...DEV_HOSTS].filter((h): h is string => !!h))];
  const secret = env.BETTER_AUTH_SECRET?.trim();
  if (!secret) console.warn("[auth] BETTER_AUTH_SECRET is not set: sessions use an insecure development secret");

  return {
    appName: "HeatmapSEO",
    // The kysely adapter recognises a D1 binding (it has prepare, batch and exec).
    database: db as unknown as Parameters<typeof betterAuth>[0]["database"],
    secret: secret || "heatmapseo-dev-secret-change-me-0123456789abcdef",
    baseURL: { allowedHosts, fallback: base, protocol: "auto" as const },
    // The marketing site signs out from its header (lib/server/site-cors.ts).
    disabledPaths: UNUSED_OAUTH,
    trustedOrigins: [...(base ? [base] : []), ...siteOrigins(env.SITE_ORIGINS)],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      // Someone resetting a password may be locking an intruder out, so the apps they connected go too.
      onPasswordReset: async ({ user }: { user: { id: string } }) => disconnectUser(db, user.id),
      sendResetPassword: async ({ user, url }: { user: { email: string }; url: string }) => {
        await mail.send(resetPassword(user.email, url, brand));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 3600,
      sendVerificationEmail: async ({ user, url }: { user: { email: string }; url: string }) => {
        await mail.send(verifyEmail(user.email, url, brand));
      },
    },
    socialProviders: googleEnabled(env) ? { google: { clientId: env.GOOGLE_CLIENT_ID!.trim(), clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(), prompt: "select_account" as const } } : {},
    databaseHooks: {
      user: {
        create: {
          async after(user: { id: string }, ctx: { request?: Request; body?: { callbackURL?: string } } | null) {
            if (!env.onSignup || !ctx?.request) return;
            try {
              const path = new URL(ctx.request.url).pathname;
              if (path === "/api/auth/sign-up/email") {
                const target = new URL(ctx.body?.callbackURL || "/", ctx.request.url);
                if (!target.pathname.startsWith("/accept-invite/")) env.onSignup(ctx.request, user.id, "email");
              } else if (path === "/api/auth/callback/google") {
                // Only public Google signups request this return destination. Invitations do not.
                const state = await getOAuthState();
                if (state?.newUserURL && new URL(state.newUserURL, ctx.request.url).pathname === "/sign-up/done") {
                  env.onSignup(ctx.request, user.id, "google");
                }
              }
            } catch {
              console.warn("[analytics] Skipped signup measurement");
            }
          },
        },
      },
    },
    account: { accountLinking: { enabled: true, trustedProviders: ["google"] } },
    session: { expiresIn: 30 * 24 * 3600, updateAge: 24 * 3600 },
    rateLimit: { enabled: true, window: 60, max: 60 },
    // On Workers, Cloudflare sets cf-connecting-ip to the visitor's address and replaces any value a client sends.
    // Rate limits are kept per address with it, and sessions record it. Without it every visitor shares one bucket.
    advanced: { cookiePrefix: "heatmapseo", ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    plugins: [
      oauthProvider({
        loginPage: "/sign-in",
        consentPage: "/connect",
        scopes: [...OAUTH_SCOPES],
        grantTypes: ["authorization_code", "refresh_token"],
        // Opaque tokens, looked up on every call (verifyAccessToken), so disconnecting an app works at once.
        disableJwtPlugin: true,
        storeTokens: { hash: hashToken },
        prefix: { opaqueAccessToken: TOKEN_PREFIX, refreshToken: REFRESH_PREFIX },
        // Claude may send the same refresh twice when two chats wake together.
        refreshTokenReuseInterval: 30,
        // Any MCP client may register itself (RFC 7591). That gives it nothing: a person still has to sign in and agree.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        resources: [mcpResource(appOrigin(base, "http://localhost:3000"))],
        enforcePerClientResources: false,
        // The plugin's defaults are per address, and everyone using Claude or ChatGPT comes from a few of them.
        rateLimit: { token: { window: 60, max: 600 }, register: { window: 60, max: 60 } },
        postLogin: {
          page: "/connect",
          // Someone who may not connect this workspace is told so there. Everyone else goes on to consent.
          shouldRedirect: async ({ user, session }) => !(await connectTarget(db, user, activeOrg(session))).allowed,
          consentReferenceId: async ({ user, session }) => {
            const target = await connectTarget(db, user, activeOrg(session));
            if (!target.allowed) throw new APIError("FORBIDDEN", { message: "Only the workspace's owner or an admin can connect an app." });
            return target.orgId;
          },
        },
      }),
      organization({
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
        creatorRole: "owner",
        invitationExpiresIn: 48 * 3600,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: true,
        membershipLimit: async (_user, org) => rulesFor(await orgPlan(db, org.id)).seats,
        sendInvitationEmail: async (data, request) => {
          const origin = request ? new URL(request.url).origin : base;
          const url = `${origin ?? ""}/accept-invite/${encodeURIComponent(data.id)}`;
          await mail.send(invitation(data.email, url, data.organization.name, data.inviter.user.name || data.inviter.user.email, brand));
        },
        organizationHooks: {
          beforeCreateInvitation: async ({ invitation: inv }) => {
            const plan = await orgPlan(db, inv.organizationId);
            const { members, pending } = await seatsInUse(db, inv.organizationId, inv.email);
            const refused = seatRefusal(plan, members, pending);
            if (refused) throw new APIError("FORBIDDEN", { message: refused });
          },
          beforeAddMember: async ({ member }) => {
            const plan = await orgPlan(db, member.organizationId);
            const { members } = await seatsInUse(db, member.organizationId);
            // The joining person's own invitation held their seat, so only members count here.
            const refused = seatRefusal(plan, members, 0);
            if (refused) throw new APIError("FORBIDDEN", { message: refused });
          },
        },
      }),
    ],
  } satisfies Parameters<typeof betterAuth>[0];
}

export type Auth = ReturnType<typeof betterAuth<ReturnType<typeof authOptions>>>;

const built = new WeakMap<object, Auth>();

/** The auth instance for this database binding. */
export function authFor(db: D1, env: AuthEnv): Auth {
  let auth = built.get(db);
  if (!auth) {
    auth = betterAuth(authOptions(db, env));
    built.set(db, auth);
  }
  return auth;
}
