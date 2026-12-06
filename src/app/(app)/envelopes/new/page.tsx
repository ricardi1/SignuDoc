import { UploadShell } from "@/components/envelopes/upload-shell";
import { getAuthSession } from "@/lib/auth/server";
import { supportsDirectUploads } from "@/lib/services/storage";
import { buildPendingUploadPrefix } from "@/lib/services/storage-keys";
import { resolveActiveWorkspaceFromCookies } from "@/lib/workspace-context";

export default async function NewEnvelopePage() {
  const session = await getAuthSession();
  const workspaceContext = session
    ? await resolveActiveWorkspaceFromCookies(session.user.id)
    : null;

  const activeCompanyName =
    workspaceContext?.activeWorkspace.companyName?.trim() ||
    "Empresa Principal";
  const activeDepartmentName = workspaceContext?.activeWorkspace.name ?? null;
  const activeContextLabel = activeDepartmentName
    ? `${activeCompanyName} › ${activeDepartmentName}`
    : null;

  return (
    <UploadShell
      activeContextLabel={activeContextLabel}
      directUploadPrefix={
        supportsDirectUploads() && session
          ? buildPendingUploadPrefix(session.user.id)
          : null
      }
    />
  );
}
