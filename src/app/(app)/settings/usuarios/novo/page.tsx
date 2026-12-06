import { redirect } from "next/navigation";

import { UserFormClient } from "@/components/users/UserFormClient";
import { getAuthSession } from "@/lib/auth/server";
import {
  canUserManageUsers,
  listManageableCompaniesWithDepartments,
  resolveUserManagerScope,
} from "@/lib/users-management";

export default async function NewManagedUserPage() {
  const session = await getAuthSession();
  if (!session) {
    redirect("/login");
  }

  const allowed = await canUserManageUsers(session.user.id);
  if (!allowed) {
    redirect("/dashboard");
  }

  const [scope, manageableCompanies] = await Promise.all([
    resolveUserManagerScope(session.user.id),
    listManageableCompaniesWithDepartments(session.user.id),
  ]);

  return (
    <UserFormClient
      activeGlobalAdminCount={1}
      currentUserId={session.user.id}
      isGlobalAdmin={scope.isGlobalAdmin}
      manageableCompanies={manageableCompanies}
      mode="create"
    />
  );
}
