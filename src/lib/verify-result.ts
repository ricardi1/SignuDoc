// Shared public result types and verdict formatting for /verify. Kept free of
// database imports so the Verify form can format verdicts directly on the
// client while unit tests cover the exact wording in Node.

import { formatBrazilDateTimeFromUnix } from "./format-date.ts";

export type VerifyFileKind = "signed-document" | "certificate";

export type VerifyEnvelopeStatus = "completed" | "declined" | "voided";

export type VerifyResult =
  | { match: false }
  | {
      /** People who approved or rejected instead of signing. */
      approverCount: number;
      envelopeDeleted: false;
      envelopeId: string;
      fileKind: VerifyFileKind;
      finishedAt: number | null;
      logoUrl?: string | null;
      match: true;
      organizationName?: string | null;
      signerCount: number;
      status: VerifyEnvelopeStatus;
      title: string;
    }
  | {
      deletedAt: number | null;
      envelopeDeleted: true;
      envelopeId: string | null;
      fileKind: VerifyFileKind;
      finishedAt: number | null;
      match: true;
      status: VerifyEnvelopeStatus | null;
      title: string | null;
    };

export type VerifyVerdict = {
  detail: string;
  heading: string;
  tone: "danger" | "success";
};

const STATUS_WORDS: Record<VerifyEnvelopeStatus, string> = {
  completed: "concluído",
  declined: "recusado",
  voided: "cancelado",
};

function formatUtcTimestamp(timestamp: number): string {
  return formatBrazilDateTimeFromUnix(timestamp);
}

export function formatVerifyVerdict(result: VerifyResult): VerifyVerdict {
  if (!result.match) {
    return {
      detail:
        "Este site não tem registro deste arquivo exato. Ele pode ser uma cópia não assinada, ter sido alterado ou salvo novamente por outro programa, ter vindo de outro lugar ou pertencer a um registro que foi removido. Verifique o selo digital em um leitor de PDF ou solicite a cópia ao remetente.",
      heading: "Nenhuma correspondência.",
      tone: "danger",
    };
  }

  const fileLabel =
    result.fileKind === "signed-document"
      ? "documento assinado"
      : "certificado de auditoria";

  if (result.envelopeDeleted) {
    const heading = result.title
      ? `Este arquivo está inalterado. É o ${fileLabel} produzido por este site para \u201c${result.title}\u201d.`
      : `Este arquivo está inalterado. É o ${fileLabel} produzido por este site.`;
    const details: string[] = [];

    if (result.status) {
      details.push(
        `O envelope foi ${STATUS_WORDS[result.status]}${
          result.finishedAt !== null
            ? ` em ${formatUtcTimestamp(result.finishedAt)}`
            : ""
        }.`,
      );
    }

    details.push(
      result.deletedAt !== null
        ? `O registro do envelope foi excluído deste site em ${formatUtcTimestamp(result.deletedAt)}.`
        : "O registro do envelope foi excluído deste site.",
    );

    if (result.envelopeId) {
      details.push(`ID do envelope ${result.envelopeId}.`);
    }

    return {
      detail: details.join(" "),
      heading,
      tone: "success",
    };
  }

  const producer = result.organizationName
    ? `por ${result.organizationName}`
    : "por este site";

  return {
    detail: `O envelope foi ${STATUS_WORDS[result.status]}${
      result.finishedAt !== null
        ? ` em ${formatUtcTimestamp(result.finishedAt)}`
        : ""
    } com ${result.signerCount} signatário${result.signerCount === 1 ? "" : "s"}${
      result.approverCount
        ? ` e ${result.approverCount} aprovador${result.approverCount === 1 ? "" : "es"}`
        : ""
    }. ID do envelope ${result.envelopeId}.`,
    heading: `Este arquivo está inalterado. É o ${fileLabel} produzido ${producer} para \u201c${result.title}\u201d.`,
    tone: "success",
  };
}
