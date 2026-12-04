import {
  EnvelopeDocumentSplitView,
  type EnvelopeSignerEvidenceItem,
  type EnvelopeWebhookLogItem,
} from "@/components/envelopes/EnvelopeDocumentSplitView";
import {
  EnvelopeDetailShell,
  type EnvelopeDeletionNotice,
} from "@/components/envelopes/envelope-detail-shell";
import { isAdminUser } from "@/lib/auth/admin";
import { getAuthSession } from "@/lib/auth/server";
import { getDb, queryMany, queryOne } from "@/lib/db/connection";
import {
  formatEnvelopeOwner,
  resolveEnvelopeViewerAccess,
} from "@/lib/envelope-access";
import { getScheduledEnvelopeDeletion } from "@/lib/envelope-deletion";
import { getEnvelopeDetailDataForUser } from "@/lib/envelopes";
import { formatBrazilDateTimeFromUnix } from "@/lib/format-date";
import {
  WORKSPACE_PERMISSIONS,
  type WorkspacePermission,
} from "@/lib/permissions";
import { getUserWorkspacePermissions } from "@/lib/workspace-rbac";

type EnvelopeDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function EnvelopeDetailPage({
  params,
}: EnvelopeDetailPageProps) {
  const { id } = await params;

  let detailRecord: Awaited<ReturnType<typeof getEnvelopeDetailDataForUser>> =
    null;
  let initialState: "error" | "not-found" | undefined;
  let canDeleteFinished = false;
  let ownerLabel: string | undefined;
  let ownerListView: "all" | "team" = "all";
  let scheduledDeletion: EnvelopeDeletionNotice | undefined;
  let externalId: string | null = null;
  let webhookDeliveries: EnvelopeWebhookLogItem[] = [];
  let signerEvidences: EnvelopeSignerEvidenceItem[] = [];
  let canDownload = true;
  let canEdit = true;
  let canInPerson = true;
  let canRemind = true;
  let canVoid = true;
  let isSuperAdmin = false;
  let effectivePermissions: WorkspacePermission[] = [];
  let envelopeWorkspaceId: string | null = null;

  try {
    const session = await getAuthSession();
    isSuperAdmin = session
      ? await isAdminUser(session.user.id, getDb())
      : false;
    // Its sender's, or, once sent, a teammate's or any administrator's.
    const access = session
      ? await resolveEnvelopeViewerAccess(session.user.id, id, getDb())
      : null;

    if (access && session) {
      const envMeta = await queryOne<{
        externalId: string | null;
        workspaceId: string | null;
      }>(
        getDb(),
        `SELECT external_id AS "externalId", workspace_id AS "workspaceId" FROM envelopes WHERE id = $1 LIMIT 1`,
        [id],
      );
      externalId = envMeta?.externalId ?? null;
      envelopeWorkspaceId = envMeta?.workspaceId ?? null;

      const permissions = isSuperAdmin
        ? new Set<WorkspacePermission>(WORKSPACE_PERMISSIONS)
        : envMeta?.workspaceId
          ? await getUserWorkspacePermissions(
              session.user.id,
              envMeta.workspaceId,
              getDb(),
            )
          : null;

      effectivePermissions = permissions ? Array.from(permissions) : [];

      const canView =
        isSuperAdmin ||
        access.viewerIsOwner ||
        !permissions ||
        permissions.has("envelopes.view_all");

      if (canView) {
        detailRecord = await getEnvelopeDetailDataForUser(
          access.ownerUserId,
          id,
          getDb(),
        );
        if (permissions) {
          canDownload = isSuperAdmin || permissions.has("envelopes.download");
          canEdit = isSuperAdmin || permissions.has("envelopes.create");
          canInPerson =
            isSuperAdmin ||
            permissions.has("envelopes.remind") ||
            permissions.has("envelopes.create");
          canRemind = isSuperAdmin || permissions.has("envelopes.remind");
          canVoid = isSuperAdmin || permissions.has("envelopes.void");
        }
      }
    }

    if (detailRecord) {
      const deliveries = envelopeWorkspaceId
        ? await queryMany<EnvelopeWebhookLogItem>(
            getDb(),
            `
              SELECT
                wd.id,
                COALESCE(wd.event, wd.event_type) AS event,
                COALESCE(wd.status_code, wd.last_status_code) AS "statusCode",
                COALESCE(wd.response_body, wd.last_error) AS "responseBody",
                COALESCE(wd.success, wd.status = 'delivered') AS success,
                wd.created_at AS "createdAt"
              FROM webhook_deliveries wd
              JOIN public.webhooks w ON w.id = wd.webhook_id
              WHERE wd.envelope_id = $1
                AND w.workspace_id = $2
              ORDER BY wd.created_at DESC
              LIMIT 30
            `,
            [id, envelopeWorkspaceId],
          ).catch(() => [])
        : [];
      webhookDeliveries = deliveries.map((d) => ({
        ...d,
        createdAt: Number(d.createdAt),
      }));

      const rawEvidences = await queryMany<{
        channel: string | null;
        createdAt: number;
        geoAccuracy: string | number | null;
        geoLat: string | number | null;
        geoLng: string | number | null;
        geoStatus: string | null;
        hostEmail: string | null;
        hostName: string | null;
        ipAddress: string | null;
        signatureFont: string | null;
        signatureMode: string | null;
        signerEmail: string | null;
        signerId: string | null;
        signerName: string | null;
        userAgent: string | null;
      }>(
        getDb(),
        `
          SELECT
            ae.created_at AS "createdAt",
            ae.ip_address AS "ipAddress",
            ae.user_agent AS "userAgent",
            ae.metadata->>'signerId' AS "signerId",
            COALESCE(ae.metadata->>'signerName', ae.actor_email) AS "signerName",
            COALESCE(ae.metadata->>'signerEmail', ae.actor_email) AS "signerEmail",
            ae.metadata->>'channel' AS channel,
            ae.metadata->>'signatureMode' AS "signatureMode",
            ae.metadata->>'signatureFont' AS "signatureFont",
            ae.metadata->'geolocation'->>'status' AS "geoStatus",
            ae.metadata->'geolocation'->>'lat' AS "geoLat",
            ae.metadata->'geolocation'->>'lng' AS "geoLng",
            ae.metadata->'geolocation'->>'accuracy' AS "geoAccuracy",
            ae.metadata->'inPerson'->>'hostName' AS "hostName",
            ae.metadata->'inPerson'->>'hostEmail' AS "hostEmail"
          FROM audit_events ae
          WHERE ae.envelope_id = $1
            AND ae.event IN ('signed', 'approved')
          ORDER BY ae.created_at ASC
        `,
        [id],
      ).catch(() => []);

      signerEvidences = rawEvidences.map((row, idx) => ({
        channel: row.channel === "in_person" ? "in_person" : "remote",
        createdAt: Number(row.createdAt),
        geoAccuracy:
          row.geoAccuracy !== null && row.geoAccuracy !== ""
            ? Number(row.geoAccuracy)
            : null,
        geoLat:
          row.geoLat !== null && row.geoLat !== "" ? Number(row.geoLat) : null,
        geoLng:
          row.geoLng !== null && row.geoLng !== "" ? Number(row.geoLng) : null,
        geoStatus: row.geoStatus ?? null,
        hostLabel: row.hostName
          ? row.hostEmail && row.hostEmail !== row.hostName
            ? `${row.hostName} (${row.hostEmail})`
            : row.hostName
          : (row.hostEmail ?? null),
        id: row.signerId ?? `sig-ev-${idx}`,
        ipAddress: row.ipAddress ?? null,
        signatureFont: row.signatureFont ?? null,
        signatureMode:
          row.signatureMode === "typed" || row.signatureMode === "drawn"
            ? row.signatureMode
            : null,
        signerEmail: row.signerEmail ?? "",
        signerName: row.signerName ?? "Signatário",
        userAgent: row.userAgent ?? null,
      }));
    }
    initialState = detailRecord ? undefined : "not-found";
    ownerLabel =
      access && !access.viewerIsOwner ? formatEnvelopeOwner(access) : undefined;
    // Only an administrator may delete a finished envelope.
    canDeleteFinished =
      detailRecord !== null &&
      session !== null &&
      (await isAdminUser(session.user.id, getDb()));
    // Back to everyone's envelopes for an administrator, to the team's
    // for a teammate.
    ownerListView = canDeleteFinished ? "all" : "team";

    const scheduled = detailRecord
      ? await getScheduledEnvelopeDeletion(id, getDb())
      : null;

    scheduledDeletion = scheduled
      ? {
          deleteOnLabel: formatBrazilDateTimeFromUnix(scheduled.deleteAfter),
          // Why is for administrators; the sender is told who asked.
          reason: canDeleteFinished ? scheduled.reason : null,
          requestedByEmail: scheduled.requestedByEmail,
        }
      : undefined;
  } catch {
    initialState = "error";
  }

  if (!detailRecord) {
    return (
      <EnvelopeDetailShell
        canDeleteFinished={canDeleteFinished}
        envelopeId={id}
        externalId={externalId}
        initialState={initialState}
        key={id}
        ownerLabel={ownerLabel}
        ownerListView={ownerListView}
        record={undefined}
        scheduledDeletion={scheduledDeletion}
      />
    );
  }

  return (
    <div className="space-y-6">
      <EnvelopeDocumentSplitView
        canDownload={canDownload}
        canEdit={canEdit}
        canInPerson={canInPerson}
        canRemind={canRemind}
        canVoid={canVoid}
        effectivePermissions={effectivePermissions}
        envelopeId={id}
        externalId={externalId}
        isSuperAdmin={isSuperAdmin}
        record={detailRecord}
        signerEvidences={signerEvidences}
        webhookDeliveries={webhookDeliveries}
      />

      <details className="panel group p-4 sm:px-6">
        <summary className="cursor-pointer list-none text-sm font-bold text-(--secondary) transition hover:text-(--fg)">
          Mais ações, prazo, lembretes automáticos e detalhes avançados
        </summary>
        <div className="mt-5 border-t border-(--border) pt-5">
          <EnvelopeDetailShell
            canDeleteFinished={canDeleteFinished}
            envelopeId={id}
            externalId={externalId}
            initialState={initialState}
            key={id}
            ownerLabel={ownerLabel}
            ownerListView={ownerListView}
            record={detailRecord}
            scheduledDeletion={scheduledDeletion}
          />
        </div>
      </details>
    </div>
  );
}
