import { getDb, queryMany, queryOne, type DbExecutor } from "./db/connection.ts";
import { createRecipientDownloadLink } from "./downloads.ts";
import { logRouteError } from "./security/logging.ts";
import { hashOpaqueToken } from "./services/opaque-tokens.ts";
import type { PublicSignerSummary } from "./signing-format.ts";

export type { PublicSignerSummary } from "./signing-format.ts";
export { formatSignerRoleLabel, formatTaxIdDisplay } from "./signing-format.ts";

export type PublicSigningContext = {
  currentSigner: {
    email: string;
    id: string;
    name: string;
    role: string;
    signedAt: number | null;
    taxId: string | null;
  } | null;
  downloadUrl: string | null;
  envelopeId: string | null;
  envelopeStatus: string | null;
  envelopeTitle: string | null;
  signedCount: number;
  signers: PublicSignerSummary[];
  totalSigners: number;
  workspaceId: string | null;
};

export async function getPublicSigningContext(
  token: string,
  database: DbExecutor = getDb(),
): Promise<PublicSigningContext> {
  const empty: PublicSigningContext = {
    currentSigner: null,
    downloadUrl: null,
    envelopeId: null,
    envelopeStatus: null,
    envelopeTitle: null,
    signedCount: 0,
    signers: [],
    totalSigners: 0,
    workspaceId: null,
  };

  try {
    const row = await queryOne<{
      envelopeId: string;
      envelopeStatus: string;
      envelopeTitle: string;
      signerEmail: string;
      signerId: string;
      signerName: string;
      signerRole: string | null;
      signerSignedAt: number | null;
      signerTaxId: string | null;
      workspaceId: string | null;
    }>(
      database,
      `
        SELECT
          e.id AS "envelopeId",
          e.status AS "envelopeStatus",
          e.title AS "envelopeTitle",
          e.workspace_id AS "workspaceId",
          s.id AS "signerId",
          s.name AS "signerName",
          s.email AS "signerEmail",
          s.role AS "signerRole",
          s.signed_at AS "signerSignedAt",
          s.tax_id AS "signerTaxId"
        FROM signers s
        JOIN envelopes e ON e.id = s.envelope_id
        WHERE s.signing_token_hash = $1
        LIMIT 1
      `,
      [hashOpaqueToken(token)],
    );

    if (!row) {
      return empty;
    }

    const signers = await queryMany<PublicSignerSummary>(
      database,
      `
        SELECT
          id,
          name,
          COALESCE(role, 'signer') AS role,
          signed_at AS "signedAt",
          sign_order AS "signOrder"
        FROM signers
        WHERE envelope_id = $1
        ORDER BY sign_order ASC, created_at ASC
      `,
      [row.envelopeId],
    );

    const signedCount = signers.filter((s) => s.signedAt !== null).length;

    let downloadUrl: string | null = null;
    if (row.envelopeStatus === "completed") {
      try {
        const issued = await createRecipientDownloadLink(
          {
            envelopeId: row.envelopeId,
            fileType: "signed",
            signerId: row.signerId,
          },
          { database },
        );
        downloadUrl = `/api/download/${encodeURIComponent(issued.token)}`;
      } catch (error) {
        logRouteError(error, {
          category: "signing",
          message: "Failed to issue signed document download link.",
          metadata: { envelopeId: row.envelopeId, signerId: row.signerId },
        });
        downloadUrl = null;
      }
    }

    return {
      currentSigner: {
        email: row.signerEmail,
        id: row.signerId,
        name: row.signerName,
        role: row.signerRole ?? "signer",
        signedAt: row.signerSignedAt,
        taxId: row.signerTaxId,
      },
      downloadUrl,
      envelopeId: row.envelopeId,
      envelopeStatus: row.envelopeStatus,
      envelopeTitle: row.envelopeTitle,
      signedCount,
      signers,
      totalSigners: signers.length,
      workspaceId: row.workspaceId,
    };
  } catch (error) {
    logRouteError(error, {
      category: "signing",
      message: "Failed to load public signing context.",
    });
    return empty;
  }
}
