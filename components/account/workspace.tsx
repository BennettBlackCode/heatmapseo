"use client";

import { createContext, useContext } from "react";
import type { WorkspaceView } from "@/lib/server/workspace";

const Ctx = createContext<WorkspaceView | null>(null);

/** The signed-in workspace, handed down from the server layout. No keys in it. */
export function WorkspaceProvider({ value, children }: { value: WorkspaceView; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The signed-in workspace, or null outside the app (share pages, sign-in). */
export const useWorkspace = () => useContext(Ctx);
