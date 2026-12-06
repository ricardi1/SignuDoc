import { redirect } from "next/navigation";

import { CompaniesListClient } from "@/components/companies/CompaniesListClient";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import {
  isAnyCompanyAdmin,
  listCompaniesWithStatsForUser,
} from "@/lib/companies";

export default async function EmpresasPage() {
  const session = await getAuthSession();
  if (!session) {
    redirect("/login");
  }

  const [isGlobalAdmin, canAccessCompanies, initialCompanies] =
    await Promise.all([
      isAdminUser(session.user.id),
      isAnyCompanyAdmin(session.user.id),
      listCompaniesWithStatsForUser(session.user.id),
    ]);

  if (!isGlobalAdmin && !canAccessCompanies) {
    redirect("/dashboard");
  }

  return (
    <CompaniesListClient
      initialCompanies={initialCompanies}
      isGlobalAdmin={isGlobalAdmin}
    />
  );
}
