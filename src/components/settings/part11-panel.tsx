"use client";

import { useState } from "react";

// Part 11 mode. Administrators only. The install's audit trail is in the
// security panel.

const GENERIC_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";

export function Part11Panel({ initialEnabled }: { initialEnabled: boolean }) {
  const enabled = initialEnabled;
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function changeMode(next: boolean) {
    setIsSaving(true);
    setError(null);

    try {
      const response = await fetch("/api/admin/part11", {
        body: JSON.stringify({ enabled: next }),
        headers: { "content-type": "application/json" },
        method: "PUT",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        part11Mode?: boolean;
      } | null;

      if (!response.ok || typeof payload?.part11Mode !== "boolean") {
        setError(payload?.error ?? GENERIC_ERROR_MESSAGE);
        return;
      }

      // The People list and the retention field depend on the mode.
      window.location.reload();
    } catch {
      setError(GENERIC_ERROR_MESSAGE);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5 border-t border-(--border) pt-8" id="part11">
      <div className="space-y-2">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
          Modo FDA 21 CFR Part 11
        </h3>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Para registros regulados. Enquanto estiver ativado, os envelopes são
          enviados apenas para pessoas com conta aqui cuja identidade foi
          confirmada por um administrador em Pessoas. Cada signatário informa
          seu endereço de e-mail e senha para abrir o documento e novamente para
          assinar, além de confirmar o significado da assinatura, que é impresso
          ao lado dela junto com seu nome e a data/hora. Cinco senhas incorretas
          bloqueiam a conta para assinatura e enviam um e-mail aos
          administradores. Envelopes concluídos nunca são excluídos pelo período
          de retenção ou por uma solicitação de dados, e o cancelamento exige um
          motivo.
        </p>
        <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
          Ativá-lo não torna este site automaticamente em conformidade. Sua
          organização ainda precisa validar o sistema, elaborar e seguir seus
          próprios procedimentos, treinar sua equipe e certificar suas
          assinaturas eletrônicas junto à FDA.
        </p>
      </div>

      {error ? (
        <div className="notice notice-danger" role="alert">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <span className={`pill ${enabled ? "pill-success" : "pill-neutral"}`}>
          {enabled ? "Ativado" : "Desativado"}
        </span>
        <button
          className={enabled ? "btn-quiet btn-quiet-danger" : "btn-quiet"}
          disabled={isSaving}
          onClick={() => void changeMode(!enabled)}
          type="button"
        >
          {isSaving
            ? "Salvando..."
            : enabled
              ? "Desativar modo 21 CFR Part 11"
              : "Ativar modo 21 CFR Part 11"}
        </button>
      </div>
    </div>
  );
}
