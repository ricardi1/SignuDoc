import { notFound, redirect } from "next/navigation";

import { CompanyDetailClient } from "@/components/companies/CompanyDetailClient";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import {
  getCompanyById,
  isCompanyAdmin,
  listCompanyDepartments,
} from "@/lib/companies";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function SettingsCompanyDetailPage({ params }: Props) {
  const [session, { id }] = await Promise.all([getAuthSession(), params]);
  if (!session) {
    redirect("/login");
  }

  const [isAdmin, canManage, company] = await Promise.all([
    isAdminUser(session.user.id),
    isCompanyAdmin(session.user.id, id),
    getCompanyById(id),
  ]);

  if (!company) {
    notFound();
  }

  if (!isAdmin && !canManage) {
    redirect("/settings?section=empresas");
  }

  const departments = await listCompanyDepartments(company.id);

  return (
    <CompanyDetailClient
      backHref="/settings?section=empresas"
      canDeactivate={isAdmin}
      initialCompany={company}
      initialDepartments={departments}
    />
  );
}
