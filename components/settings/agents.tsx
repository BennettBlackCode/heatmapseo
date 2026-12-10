"use client";

import { useState } from "react";
import { SegmentedControl } from "@/components/ui/controls";
import { InfoTip } from "@/components/ui/tooltip";
import type { ApiKeyInfo } from "@/lib/server/api-keys";
import { api, btnDanger, btnPrimary, card, CardHead, CopyButton, CopyField, input, label, Note, Pill, type SettingsStatus } from "./parts";

const PLACEHOLDER = "YOUR_API_KEY";
/** The skill file is a public static asset of the app itself. */
const SKILL_PATH = "/skills/heatmapseo/SKILL.md";

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

function ago(iso: string | null) {
  if (!iso) return "Never used";
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 2) return "Used just now";
  if (min < 60) return `Used ${min} min ago`;
  if (min < 48 * 60) return `Used ${Math.round(min / 60)} h ago`;
  return `Used ${dateFmt.format(new Date(iso))}`;
}

function Snippet({ text, name }: { text: string; name: string }) {
  return (
    <div className="relative">
      <pre aria-label={name} tabIndex={0} className="scroll-quiet overflow-x-auto rounded-inset bg-surface-2 p-3.5 pb-14 font-code text-caption leading-[1.65] whitespace-pre outline-none focus-visible:ring-2 focus-visible:ring-fg/70">
        {text}
      </pre>
      <CopyButton text={text} className="absolute right-2.5 bottom-2.5 w-[96px]" />
    </div>
  );
}

function Row({ name, tip, children }: { name: string; tip?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className={`${label} mb-1.5 flex items-center gap-0.5`}>
        {name}
        {tip && (
          <InfoTip label={name} width={300}>
            {tip}
          </InfoTip>
        )}
      </div>
      {children}
    </div>
  );
}

type Client = "claude-code" | "claude" | "cursor" | "chatgpt";
const CLIENTS: { value: Client; label: string }[] = [
  { value: "claude-code", label: "Claude Code" },
  { value: "claude", label: "Claude" },
  { value: "cursor", label: "Cursor" },
  { value: "chatgpt", label: "ChatGPT" },
];

const URL_KEY_TIP = "The key rides in the address here, because this client can't send it in a header. Anyone with the full address can use the key, so treat it like a password, and revoke the key if it leaks.";

function Connect({ url, apiKey }: { url: string; apiKey: string }) {
  const [client, setClient] = useState<Client>("claude-code");
  const withKey = `${url}?key=${apiKey}`;
  return (
    <section aria-label="Connect" className={`${card} p-5`}>
      <CardHead title="Connect" tip={apiKey === PLACEHOLDER ? `Pick where your agent runs and copy what it needs. Create a key above and it is filled in here; otherwise replace ${PLACEHOLDER} yourself.` : "Pick where your agent runs and copy what it needs. The key you just created is filled in. It won't be shown again after you leave this page."} />
      <SegmentedControl label="Agent" options={CLIENTS} value={client} onChange={setClient} className="scroll-none mt-4 max-w-full overflow-x-auto" />

      <div className="mt-4 space-y-4">
        {client === "claude-code" && (
          <>
            <Row name="Add the server" tip="Run this in a terminal. Add --scope user to make it available in every project, or --scope project to share it through the repo's .mcp.json (leave the key out of a shared file).">
              <Snippet name="Claude Code command" text={`claude mcp add --transport http heatmapseo ${url} \\\n  --header "Authorization: Bearer ${apiKey}"`} />
            </Row>
            <Row name="Add the skill" tip="Optional. A skill file that teaches Claude how to run a local SEO audit with these tools: estimate first, state the cost, read a scan properly. This installs it for your user.">
              <Snippet name="Skill install command" text={`mkdir -p ~/.claude/skills/heatmapseo\ncurl -fsSL ${new URL(SKILL_PATH, url).href} \\\n  -o ~/.claude/skills/heatmapseo/SKILL.md`} />
            </Row>
          </>
        )}

        {client === "claude" && (
          <>
            <Row name="Server URL" tip="In claude.ai or the Claude desktop app: Customize → Connectors → Add → Add custom connector. Name it HeatmapSEO, paste this address, and choose No sign-in.">
              <CopyField label="Server URL" value={url} />
            </Row>
            <Row name="Request header: authorization" tip="In the same dialog, open Request headers, pick authorization, and paste this as the value, with the word Bearer and the space. Request headers are still rolling out: if your dialog doesn't have the section, use the address below instead.">
              <CopyField label="Authorization header value" value={`Bearer ${apiKey}`} />
            </Row>
            <Row name="Or one address with the key in it" tip={`For a dialog with no Request headers section: paste this as the server URL and choose No sign-in. ${URL_KEY_TIP}`}>
              <CopyField label="Server URL with key" value={withKey} />
            </Row>
          </>
        )}

        {client === "cursor" && (
          <Row name="mcp.json" tip="Save as .cursor/mcp.json in a project, or ~/.cursor/mcp.json for every project. If the file already has servers, add the heatmapseo entry beside them.">
            <Snippet name="Cursor configuration" text={JSON.stringify({ mcpServers: { heatmapseo: { url, headers: { Authorization: `Bearer ${apiKey}` } } } }, null, 2)} />
          </Row>
        )}

        {client === "chatgpt" && (
          <Row name="Server URL" tip={`At chatgpt.com/plugins choose +, then Add custom MCP server. Paste this as the Server URL and set Authentication to No authentication. ${URL_KEY_TIP}`}>
            <CopyField label="Server URL with key" value={withKey} />
          </Row>
        )}
      </div>
    </section>
  );
}

export function Agents({ status, onStatus }: { status: SettingsStatus; onStatus: (s: SettingsStatus) => void }) {
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ id: string; key: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url = `${window.location.origin}/mcp`;
  const keys = status.apiKeys;

  const act = async (what: string, fn: () => Promise<ApiKeyInfo[]>) => {
    setBusy(what);
    setError(null);
    try {
      onStatus({ ...status, apiKeys: await fn() });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  };
  const create = () =>
    act("create", async () => {
      const res = await api<{ key: string; info: ApiKeyInfo; apiKeys: ApiKeyInfo[] }>("/api-keys", "POST", { name });
      setFresh({ id: res.info.id, key: res.key });
      setName("");
      return res.apiKeys;
    });
  const revoke = (id: string) =>
    act(id, async () => {
      const res = await api<{ apiKeys: ApiKeyInfo[] }>(`/api-keys/${id}`, "DELETE");
      if (fresh?.id === id) setFresh(null);
      return res.apiKeys;
    });

  return (
    <div className="space-y-[18px]">
      <section aria-label="MCP server" className={`${card} p-5`}>
        <CardHead
          title="MCP server"
          tipWidth={300}
          tip="Lets an AI agent work in this workspace: find a business, estimate a scan or audit, run it, read the results and manage repeats. Every tool that spends money needs a cost ceiling the agent has to state, and the monthly spend cap applies to agents too."
          right={!status.storage && <Pill tone="warn">Needs a database</Pill>}
        />
        <div className="mt-4 space-y-5">
          <CopyField label="MCP server URL" value={url} />

          <div>
            <div className={`${label} flex items-center gap-0.5`}>
              API keys
              <InfoTip label="API keys" width={300}>
                An agent proves who it is with a key. Give each agent its own, so you can revoke one without touching the others. A key opens the MCP server and the clients API, never this dashboard. Only a fingerprint of it is stored, so it is shown once: copy it when you create it.
              </InfoTip>
            </div>

            {keys.length > 0 && (
              <ul className="mt-2 divide-y divide-border">
                {keys.map((k) => (
                  <li key={k.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-small font-semibold">{k.name}</div>
                      <div className="mt-0.5 truncate text-caption font-medium">
                        <span className="font-code font-normal">{k.prefix}…</span> · {ago(k.lastUsedAt)}
                      </div>
                    </div>
                    <button type="button" disabled={!!busy} onClick={() => void revoke(k.id)} className={btnDanger}>
                      {busy === k.id ? "Revoking…" : "Revoke"}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {fresh && (
              <div className="mt-2 rounded-inset bg-surface-2 p-3.5">
                <div className="flex items-center gap-1">
                  <Pill tone="accent">Shown once</Pill>
                  <InfoTip label="the new key" width={264}>
                    This is the only time the key is shown. Copy it now, or use the snippets below, which have it filled in until you leave this page.
                  </InfoTip>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 font-code text-caption font-medium break-all">{fresh.key}</code>
                  <CopyButton primary text={fresh.key} label="Copy key" className="w-[116px]" />
                </div>
              </div>
            )}

            <form
              className="mt-3 flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy && status.storage) void create();
              }}
            >
              <input aria-label="Name for the new key" placeholder="Name, e.g. Claude Code" maxLength={60} disabled={!status.storage} value={name} onChange={(e) => setName(e.target.value)} className={input} />
              <button type="submit" disabled={!!busy || !status.storage} className={btnPrimary}>
                {busy === "create" ? "Creating…" : "Create key"}
              </button>
            </form>
            <div className="mt-2 empty:hidden">{error && <Note ok={false}>{error}</Note>}</div>
          </div>
        </div>
      </section>

      <Connect url={url} apiKey={fresh?.key ?? PLACEHOLDER} />
    </div>
  );
}
