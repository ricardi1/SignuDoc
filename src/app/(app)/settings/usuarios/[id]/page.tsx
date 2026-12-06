import { notFound, redirect } from "next/navigation";

import { UserFormClient } from "@/components/users/UserFormClient";
import { getAuthSession } from "@/lib/auth/server";
import {
  getManagedUserForActor,
  UserManagementError,
} from "@/lib/users-management";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function EditManagedUserPage({ params }: Props) {
  const [session, { id }] = await Promise.all([getAuthSession(), params]);
  if (!session) {
    redirect("/login");
  }

  try {
    const data = await getManagedUserForActor(session.user.id, id);
    return (
      <UserFormClient
        activeGlobalAdminCount={data.activeGlobalAdminCount}
        currentUserId={data.currentUserId}
        initialUser={data.user}
        isGlobalAdmin={data.isGlobalAdmin}
        manageableCompanies={data.manageableCompanies}
        mode="edit"
      />
    );
  } catch (error) {
    if (error instanceof UserManagementError && error.statusCode === 404) {
      notFound();
    }
    redirect("/settings?section=usuarios");
  }
}
