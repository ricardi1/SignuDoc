"use client";

import { useState } from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";

// Answers a signer who asks what is stored about them, or for it to be
// erased. Administrators only.

type ErasureResult = {
  deletedEnvelopes: number;
  deletedWebhookDeliveries?: number;
  removedFromDrafts: number;
  keptPart11?: { id: string; title: string }[];
  skippedInProgress: { id: string; title: string }[];
};

export function SignerDataPanel() {
  const [email, setEmail] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [isErasing, setIsErasing] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    tone: "error" | "success";
  } | null>(null);
  const trimmed = email.trim();
  const exportHref = `/api/admin/signer-data?email=${encodeURIComponent(trimmed)}`;

  async function erase() {
    setIsErasing(true);
    setMessage(null);

    try {
      const response = await fetch("/api/admin/signer-data", {
        body: JSON.stringify({ confirmation, email: trimmed }),
        headers: { "content-type": "application/json" },
        method: "DELETE",
      });
      const payload = (await response.json().catch(() => null)) as
        (ErasureResult & { error?: string }) | null;

      if (!response.ok || !payload) {
        setMessage({
          text: payload?.error ?? "Não foi possível concluir essa solicitação.",
          tone: "error",
        });
        return;
      }

      const webhookDeliveries = payload.deletedWebhookDeliveries
        ? ` ${String(payload.deletedWebhookDeliveries)} ${payload.deletedWebhookDeliveries === 1 ? "entrega de webhook armazenada foi excluída" : "entregas de webhook armazenadas foram excluídas"}.`
        : "";
      const skipped = payload.skippedInProgress.length
        ? ` ${String(payload.skippedInProgress.length)} envelope(s) ainda aguardando assinatura foram mantidos: cancele-os primeiro e solicite a exclusão novamente.`
        : "";
      const kept = payload.keptPart11?.length
        ? ` ${String(payload.keptPart11.length)} registro(s) 21 CFR Part 11 foram mantidos: eles só podem ser excluídos manualmente, quando as regras aplicáveis permitirem.`
        : "";

      setMessage({
        text: `${String(payload.deletedEnvelopes)} envelope(s) concluído(s) excluído(s) e signatário removido de ${String(payload.removedFromDrafts)} rascunho(s).${webhookDeliveries}${skipped}${kept}`,
        tone: "success",
      });
      setConfirmation("");
    } catch {
      setMessage({
        text: "Não foi possível concluir essa solicitação.",
        tone: "error",
      });
    } finally {
      setIsErasing(false);
    }
  }

  return (
    <div className="space-y-5 border-t border-(--border) pt-8">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Solicitações de dados de signatários
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Quando um signatário perguntar quais dados você mantém sobre ele,
          baixe-os aqui. Quando ele solicitar a exclusão, você pode apagar todos
          os envelopes concluídos que ele assinou, junto com seus arquivos,
          trilha de auditoria e entregas de webhook armazenadas. Registros
          assinados frequentemente precisam ser mantidos, portanto exclua apenas
          quando nenhuma lei ou disputa em aberto exigir sua retenção.
        </p>
      </div>
      <div className="grid max-w-xl gap-4">
        <FieldShell
          label="E-mail do signatário"
          name="signer-data-email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="maria@empresa.com"
          readOnly={false}
          type="email"
          value={email}
        />
        <a
          aria-disabled={trimmed.length === 0}
          className={`btn-quiet min-h-12 w-fit px-5 text-sm ${
            trimmed.length === 0 ? "pointer-events-none" : ""
          }`}
          download
          href={exportHref}
        >
          Baixar dados do signatário (JSON)
        </a>
        <FieldShell
          helper="Digite o e-mail novamente para confirmar a exclusão. Esta ação não pode ser desfeita."
          label="Confirmar exclusão"
          name="signer-data-confirm"
          onChange={(event) => setConfirmation(event.target.value)}
          readOnly={false}
          value={confirmation}
        />
        <ShellButton
          className="w-fit border-[rgba(180,35,24,0.35)] text-(--danger) hover:border-(--danger) hover:bg-(--danger-soft) hover:text-(--danger)"
          disabled={
            trimmed.length === 0 ||
            confirmation.trim().toLowerCase() !== trimmed.toLowerCase()
          }
          loading={isErasing}
          onClick={erase}
          variant="secondary"
        >
          Excluir registros deste signatário
        </ShellButton>
        {message ? (
          <p
            className={`notice ${
              message.tone === "error" ? "notice-danger" : "notice-success"
            }`}
            role={message.tone === "error" ? "alert" : "status"}
          >
            {message.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
