/**
 * "Does this key work?" for the Settings page. Both checks are made from the
 * server, so a key being tested never has to be readable by the browser.
 */
import { autocomplete } from "../../tools/geogrid/places";

export interface DataForSeoAccount {
  login: string;
  /** USD left on the account. */
  balanceUsd: number;
}

/**
 * The account behind a DataForSEO login, from `appendix/user_data`. The call is
 * free, so it doubles as the key test and the balance readout.
 * docs.dataforseo.com/v3/appendix/user_data
 */
export async function dataForSeoAccount(login: string, password: string): Promise<DataForSeoAccount> {
  let res: Response;
  try {
    res = await fetch("https://api.dataforseo.com/v3/appendix/user_data", { headers: { Authorization: `Basic ${btoa(`${login}:${password}`)}` }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error("Couldn't reach DataForSEO. Try again.");
  }
  if (res.status === 401 || res.status === 403) throw new Error("DataForSEO rejected this login and password.");
  if (!res.ok) throw new Error(`DataForSEO answered with HTTP ${res.status}.`);
  const json = (await res.json().catch(() => null)) as { status_code?: number; status_message?: string; tasks?: { status_code?: number; status_message?: string; result?: { login?: string; money?: { balance?: number } }[] | null }[] } | null;
  const task = json?.tasks?.[0];
  if (json?.status_code !== 20000 || task?.status_code !== 20000) throw new Error(task?.status_message || json?.status_message || "DataForSEO didn't accept the request.");
  const balance = task.result?.[0]?.money?.balance;
  if (typeof balance !== "number") throw new Error("DataForSEO didn't report a balance.");
  return { login: task.result?.[0]?.login ?? login, balanceUsd: balance };
}

/** One autocomplete request: enough to know the key is valid and Places API (New) is enabled for it. */
export async function testPlacesKey(key: string): Promise<void> {
  await autocomplete(key, "plumber");
}
