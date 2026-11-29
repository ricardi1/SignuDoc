import { TemplatesShell } from "@/components/templates/templates-shell";
import { getAuthSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import { listTemplatesForUser } from "@/lib/templates";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";

export default async function TemplatesPage() {
  let templates: Awaited<ReturnType<typeof listTemplatesForUser>> = [];
  let initialState: "error" | undefined;

  try {
    const session = await getAuthSession();

    if (session) {
      const database = getDb();
      const { activeWorkspace } = await resolveActiveWorkspaceFromCookies(
        session.user.id,
        database,
      );
      templates = await listTemplatesForUser(
        session.user.id,
        database,
        activeWorkspace.id,
      );
    }
  } catch {
    initialState = "error";
  }

  return <TemplatesShell initialState={initialState} templates={templates} />;
}
