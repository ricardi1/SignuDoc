import type { Metadata } from "next";

import { PublicDocumentShell } from "@/components/layout/public-document-shell";
import { VerifyForm } from "@/components/verify/verify-form";

export const metadata: Metadata = {
  description:
    "Verifique se um PDF assinado ou certificado de auditoria é exatamente o arquivo gerado por este site.",
  title: "Verificar documento",
};

export default function VerifyPage() {
  return (
    <PublicDocumentShell
      description="Verifique se um PDF assinado ou certificado de auditoria é exatamente o arquivo gerado por este site ao concluir a assinatura. Qualquer alteração no arquivo, por menor que seja, gera uma impressão digital diferente."
      title="Verificar documento"
    >
      <div className="mx-auto w-full max-w-[52rem] space-y-8">
        <VerifyForm />
        <section className="space-y-3">
          <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
            Verificando o selo em um leitor de PDF
          </h2>
          <p>
            Documentos concluídos e certificados também contêm um selo digital.
            Abra o arquivo no Adobe Acrobat Reader ou em outro leitor de PDF e
            consulte o painel de assinaturas. O leitor informa se o documento
            foi alterado desde que foi selado. A menos que a organização tenha
            instalado um certificado de uma autoridade certificadora, o leitor
            também indicará que a identidade do signatário é desconhecida; isso
            é esperado e não afeta a verificação de integridade.
          </p>
        </section>
      </div>
    </PublicDocumentShell>
  );
}
