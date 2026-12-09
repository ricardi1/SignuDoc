import { notFound, redirect } from "next/navigation";

import { CompanyDetailClient } from "@/components/companies/CompanyDetailClient";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import {
  DEFAULT_COMPANY_ID,
  DEFAULT_COMPANY_SLUG,
  ensureDefaultCompany,
  getCompanyById,
  isCompanyAdmin,
  listCompanyDepartments,
} from "@/lib/companies";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function SettingsCompanyDetailPage({ params }: Props) {
  const [session, { id: rawId }] = await Promise.all([getAuthSession(), params]);
  if (!session) {
    redirect("/login");
  }

  let id = rawId;
  try {
    id = decodeURIComponent(rawId).trim();
  } catch {
    id = rawId.trim();
  }

  let company = await getCompanyById(id);
  if (!company && (id === DEFAULT_COMPANY_ID || id === DEFAULT_COMPANY_SLUG)) {
    company = await ensureDefaultCompany().catch(() => null);
  }

  if (!company) {
    notFound();
  }

  const [isAdmin, canManage] = await Promise.all([
    isAdminUser(session.user.id),
    isCompanyAdmin(session.user.id, company.id),
  ]);

  if (!isAdmin && !canManage) {
    redirect("/settings?section=empresas");
  }

  const departments = await listCompanyDepartments(company.id).catch(() => []);

  return (
    <CompanyDetailClient
      backHref="/settings?section=empresas"
      canDeactivate={isAdmin}
      currentUserEmail={session.user.email}
      initialCompany={company}
      initialDepartments={departments}
    />
  );
}
