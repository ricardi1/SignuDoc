"use client";

import type {
  SigningPayload,
  SigningVerificationState,
} from "@/lib/schemas/signing";
import type { PublicSignerSummary } from "@/lib/signing-format";
import { EmbedParentMessage } from "./embed-parent-message";
import { SignerVerificationScreen } from "./signer-verification-screen";
import { SigningStateScreen } from "./signing-state-screen";
import {
  SigningLiveShell,
  type ProviderSignatureProblem,
} from "./signing-live-shell";
import type { SigningWorkspaceBranding } from "./SigningTrustHeader";

type SigningUnavailableState =
  | "already-signed"
  | "completed"
  | "declined"
  | "error"
  | "expired"
  | "voided";

type SigningShellProps = {
  currentSignerSignedAt?: number | null;
  downloadUrl?: string | null;
  /**
   * Set on an embedded signing page: the site framing it, which is told
   * when the signer signs or declines, or why the page cannot be used.
   */
  embedOrigin?: string | null;
  initialState?: SigningUnavailableState;
  record?: SigningPayload;
  /** Set when the signer came back from a signing provider without signing. */
  signatureProblem?: ProviderSignatureProblem | null;
  signedCount?: number;
  signers?: PublicSignerSummary[];
  signerTaxId?: string | null;
  token: string;
  totalSigners?: number;
  verification?: SigningVerificationState;
  workspaceBranding?: SigningWorkspaceBranding;
};

const tokenStateCopy: Record<
  SigningUnavailableState,
  { description: string; title: string }
> = {
  error: {
    title: "Link de assinatura indisponível",
    description:
      "Não foi possível localizar ou carregar este documento. Verifique se o link está completo ou fale com o suporte para receber um novo acesso.",
  },
  expired: {
    title: "Este link de assinatura expirou",
    description:
      "O prazo para assinar este documento foi encerrado. Solicite um novo link ao remetente ou entre em contato com o suporte.",
  },
  "already-signed": {
    title: "Você já assinou este documento",
    description:
      "Sua assinatura já está registrada com segurança. Nenhuma ação adicional é necessária.",
  },
  completed: {
    title: "Contrato concluído por todas as partes",
    description:
      "Todos os signatários já finalizaram este documento. Você pode baixar a cópia assinada abaixo.",
  },
  voided: {
    title: "Este envelope foi cancelado",
    description:
      "O remetente cancelou este documento antes da conclusão. Caso tenha dúvidas, entre em contato com o suporte.",
  },
  declined: {
    title: "Este envelope foi recusado",
    description:
      "Uma das partes recusou ou rejeitou este documento. Nenhuma ação adicional é necessária.",
  },
};

export function SigningShell({
  currentSignerSignedAt = null,
  downloadUrl = null,
  embedOrigin = null,
  initialState,
  record,
  signatureProblem,
  signedCount = 0,
  signers = [],
  signerTaxId = null,
  token,
  totalSigners = 1,
  verification,
  workspaceBranding,
}: SigningShellProps) {
  if (record) {
    return (
      <SigningLiveShell
        embedOrigin={embedOrigin}
        record={record}
        signatureProblem={signatureProblem}
        signedCount={signedCount}
        signerTaxId={signerTaxId}
        totalSigners={totalSigners}
        workspaceBranding={workspaceBranding}
      />
    );
  }

  if (verification) {
    return <SignerVerificationScreen state={verification} token={token} />;
  }

  const state = initialState ?? "error";
  const tokenState = tokenStateCopy[state];

  return (
    <>
      {embedOrigin ? (
        <EmbedParentMessage
          message={{ state, type: "signudoc:error" }}
          origin={embedOrigin}
        />
      ) : null}
      <SigningStateScreen
        description={
          embedOrigin && state === "expired"
            ? "Peça ao aplicativo que você está usando um novo link de assinatura."
            : tokenState.description
        }
        downloadUrl={
          state === "already-signed" || state === "completed"
            ? downloadUrl
            : null
        }
        signedAt={state === "already-signed" ? currentSignerSignedAt : null}
        signers={signers}
        supportAddress={workspaceBranding?.supportAddress ?? null}
        title={tokenState.title}
        variant={
          state === "already-signed"
            ? "already-signed"
            : state === "completed"
              ? "completed"
              : "error"
        }
        workspaceBranding={workspaceBranding}
      />
    </>
  );
}
