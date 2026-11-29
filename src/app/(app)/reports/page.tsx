import type { Metadata } from "next";

import { ReportsShell } from "@/components/reports/reports-shell";
import { getAuthSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import { getReportsDataForUser, type ReportsData } from "@/lib/reports";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";

export const metadata: Metadata = {
  title: "Relatórios",
};

type ReportsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const session = await getAuthSession();
  const params = await searchParams;
  const from = firstValue(params.from).trim();
  const to = firstValue(params.to).trim();

  let data: ReportsData | undefined;
  let initialState: "default" | "error" = "error";

  try {
    if (session) {
      const database = getDb();
      const { activeWorkspace } = await resolveActiveWorkspaceFromCookies(
        session.user.id,
        database,
      );
      data = await getReportsDataForUser(
        session.user.id,
        { from, to, workspaceId: activeWorkspace.id },
        database,
      );
      initialState = "default";
    }
  } catch {
    initialState = "error";
  }

  return <ReportsShell initialData={data} initialState={initialState} />;
}
