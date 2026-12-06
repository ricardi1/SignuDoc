import { redirect } from "next/navigation";

export default function EmpresasRedirectPage() {
  redirect("/settings?section=empresas");
}
