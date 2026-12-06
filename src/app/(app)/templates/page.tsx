import { TemplatesShell } from "@/components/templates/templates-shell";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import { listTemplatesForUser } from "@/lib/templates";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";
import { canUserManageWorkspace } from "@/lib/workspaces";

export default async function TemplatesPage() {
  let templates: Awaited<ReturnType<typeof listTemplatesForUser>> = [];
  let canManageTemplates = false;
  let initialState: "error" | undefined;

  try {
    const session = await getAuthSession();

    if (session) {
      const database = getDb();
      const [{ activeWorkspace }, isAdmin] = await Promise.all([
        resolveActiveWorkspaceFromCookies(session.user.id, database),
        isAdminUser(session.user.id, database),
      ]);
      const canManageWs = await canUserManageWorkspace(
        session.user.id,
        activeWorkspace.id,
        database,
      );
      canManageTemplates = isAdmin || canManageWs;
      templates = await listTemplatesForUser(
        session.user.id,
        database,
        activeWorkspace.id,
      );
    }
  } catch {
    initialState = "error";
  }

  return (
    <TemplatesShell
      canManageTemplates={canManageTemplates}
      initialState={initialState}
      templates={templates}
    />
  );
}
