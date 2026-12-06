import { Suspense } from "react";

import { BatchesArchiveBar } from "@/components/dashboard/BatchesArchiveBar";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import {
  parseDashboardView,
  type DashboardView,
} from "@/components/dashboard/dashboard-documents-surface";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import {
  parseDashboardStatusChip,
  type DashboardStatusChip,
  type DashboardStatusCounts,
} from "@/lib/dashboard-envelopes";
import { getDb } from "@/lib/db/connection";
import {
  getDashboardStatusCounts,
  listAllEnvelopesForAdmin,
  listEnvelopesForUser,
  listTeamEnvelopesForUser,
  type DashboardEnvelopePage,
} from "@/lib/envelopes";
import {
  listFolders,
  listTags,
  type FolderRecord,
  type TagRecord,
} from "@/lib/folders-tags";
import { listTeamsForUser } from "@/lib/teams";
import {
  WORKSPACE_PERMISSIONS,
  type WorkspacePermission,
} from "@/lib/permissions";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";

/** Envelopes on one page of the dashboard. */
const DASHBOARD_PAGE_SIZE = 48;

type DashboardPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function buildDashboardHref({
  page,
  search,
  status,
  view,
}: {
  page: number;
  search: string;
  status: DashboardStatusChip;
  view: DashboardView;
}): string {
  const params = new URLSearchParams();

  if (view !== "mine") {
    params.set("view", view);
  }

  if (status !== "all") {
    params.set("status", status);
  }

  if (search) {
    params.set("q", search);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();

  return query ? `/dashboard?${query}` : "/dashboard";
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const session = await getAuthSession();
  const database = getDb();
  const params = await searchParams;
  const requestedView = parseDashboardView(firstValue(params.view));
  const statusChip = parseDashboardStatusChip(firstValue(params.status));
  const search = firstValue(params.q).trim().slice(0, 160);
  const batchKey = firstValue(params.batchKey).trim().slice(0, 120);
  const tipoDocumento = firstValue(params.tipoDocumento).trim().slice(0, 120);
  const competencia = firstValue(params.competencia).trim().slice(0, 40);
  const requestedPage = Number.parseInt(firstValue(params.page), 10);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 1
      ? requestedPage
      : 1;
  let result: DashboardEnvelopePage | undefined;
  let counts: DashboardStatusCounts = {
    all: 0,
    completed: 0,
    expired_or_voided: 0,
    overdue: 0,
    pending: 0,
  };
  let initialState: "default" | "empty" | "error" = "error";
  let views: DashboardView[] = ["mine"];
  let canEdit = true;
  let canInPerson = true;
  let isSuperAdmin = false;
  let effectivePermissions: WorkspacePermission[] = [];
  let view: DashboardView = "mine";
  let folders: FolderRecord[] = [];
  let tags: TagRecord[] = [];
  let activeWorkspaceId: string | undefined;

  try {
    if (session) {
      const workspaceContext = await resolveActiveWorkspaceFromCookies(
        session.user.id,
        database,
      );
      activeWorkspaceId = workspaceContext.activeWorkspace.id;

      const [isAdmin, teams, loadedFolders, loadedTags] = await Promise.all([
        isAdminUser(session.user.id, database),
        listTeamsForUser(session.user.id, database),
        listFolders(database, activeWorkspaceId),
        listTags(database, activeWorkspaceId),
      ]);

      isSuperAdmin = isAdmin;
      folders = loadedFolders;
      tags = loadedTags;
      views = [
        "mine",
        ...(teams.length > 0 ? (["team"] as const) : []),
        ...(isSuperAdmin ? (["all"] as const) : []),
      ];
      view = views.includes(requestedView) ? requestedView : "mine";

      if (isSuperAdmin) {
        effectivePermissions = [...WORKSPACE_PERMISSIONS];
        canEdit = true;
        canInPerson = true;
      } else if (activeWorkspaceId) {
        const permissions = await getUserWorkspacePermissions(
          session.user.id,
          activeWorkspaceId,
          database,
        );
        effectivePermissions = Array.from(permissions);
        canEdit = permissions.has("envelopes.create");
        canInPerson =
          permissions.has("envelopes.remind") ||
          permissions.has("envelopes.create");
      }
    }

    const filters = {
      ...(batchKey ? { batchKey } : {}),
      ...(competencia ? { competencia } : {}),
      limit: DASHBOARD_PAGE_SIZE,
      page,
      ...(search ? { search } : {}),
      statusChip,
      ...(tipoDocumento ? { tipoDocumento } : {}),
      ...(activeWorkspaceId ? { workspaceId: activeWorkspaceId } : {}),
    };

    if (!session) {
      result = { envelopes: [], hasMore: false };
    } else {
      const [loadedResult, loadedCounts] = await Promise.all([
        view === "all"
          ? listAllEnvelopesForAdmin(session.user.id, filters, database)
          : view === "team"
            ? listTeamEnvelopesForUser(session.user.id, filters, database)
            : listEnvelopesForUser(session.user.id, filters, database),
        getDashboardStatusCounts(
          session.user.id,
          view,
          activeWorkspaceId,
          database,
        ),
      ]);
      result = loadedResult;
      counts = loadedCounts;
    }

    initialState =
      counts.all === 0 && !search && statusChip === "all" && page === 1
        ? "empty"
        : "default";
  } catch (err) {
    const pgErr = err as {
      code?: string;
      detail?: string;
      message?: string;
      stack?: string;
    };
    console.error("[dashboard] falha ao carregar documentos:", {
      code: pgErr?.code,
      detail: pgErr?.detail,
      message: pgErr?.message ?? String(err),
      stack: pgErr?.stack,
    });
    initialState = "error";
  }

  return (
    <Suspense fallback={null}>
      <BatchesArchiveBar />
      <DashboardShell
        canEdit={canEdit}
        canInPerson={canInPerson}
        effectivePermissions={effectivePermissions}
        envelopes={result?.envelopes}
        initialCounts={counts}
        initialFolders={folders}
        initialSearch={search}
        initialState={initialState}
        initialStatus={statusChip}
        initialTags={tags}
        isSuperAdmin={isSuperAdmin}
        pagination={{
          newerHref:
            page > 1
              ? buildDashboardHref({
                  page: page - 1,
                  search,
                  status: statusChip,
                  view,
                })
              : undefined,
          olderHref: result?.hasMore
            ? buildDashboardHref({
                page: page + 1,
                search,
                status: statusChip,
                view,
              })
            : undefined,
        }}
        view={views.length > 1 ? view : undefined}
        views={views}
      />
    </Suspense>
  );
}
