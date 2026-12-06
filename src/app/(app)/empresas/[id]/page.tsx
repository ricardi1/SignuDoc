import { redirect } from "next/navigation";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function EmpresaDetailRedirectPage({ params }: Props) {
  const { id } = await params;
  redirect(`/settings/empresas/${encodeURIComponent(id)}`);
}
