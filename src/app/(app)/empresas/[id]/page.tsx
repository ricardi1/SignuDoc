import { notFound, redirect } from "next/navigation";

import { CompanyDetailClient } from "@/components/companies/CompanyDetailClient";
import { getAuthSession } from "@/lib/auth/server";
import {
  getCompanyById,
  isCompanyAdmin,
  listCompanyDepartments,
} from "@/lib/companies";

type EmpresaDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function EmpresaDetailPage({
  params,
}: EmpresaDetailPageProps) {
  const session = await getAuthSession();
  if (!session) {
    redirect("/login");
  }

  const { id } = await params;

  const allowed = await isCompanyAdmin(session.user.id, id);
  if (!allowed) {
    redirect("/empresas");
  }

  const [company, departments] = await Promise.all([
    getCompanyById(id),
    listCompanyDepartments(id),
  ]);

  if (!company) {
    notFound();
  }

  return (
    <CompanyDetailClient
      initialCompany={company}
      initialDepartments={departments}
    />
  );
}
