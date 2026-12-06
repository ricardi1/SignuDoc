import { randomUUID } from "node:crypto";

import { isAdminUser } from "./auth/admin.ts";
import {
  type DbExecutor,
  getDb,
  queryMany,
  queryOne,
} from "./db/connection.ts";
import { isMissingSchemaError } from "./settings.ts";

export type AdminAuditCategory =
  | "companies"
  | "documents"
  | "envelopes"
  | "security"
  | "users";

export type AdminAuditLogInput = {
  action: string;
  actorName?: string | null;
  actorRole?: string | null;
  actorUserId?: string | null;
  category: AdminAuditCategory;
  companyId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown> | null;
  resourceId?: string | null;
  resourceLabel?: string | null;
  resourceType: string;
  workspaceId?: string | null;
};

export type AdminAuditLogRecord = {
  action: string;
  actorName: string;
  actorRole: string;
  actorUserId: string | null;
  category: AdminAuditCategory;
  companyId: string | null;
  companyName: string | null;
  description: string;
  id: string;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  occurredAt: number;
  resourceId: string | null;
  resourceLabel: string | null;
  resourceType: string;
  workspaceId: string | null;
  workspaceName: string | null;
};

export type ListAdminAuditLogsFilters = {
  actorUserId?: string | null;
  category?: string | null;
  companyId?: string | null;
  from?: number | null;
  limit?: number;
  offset?: number;
  search?: string | null;
  to?: number | null;
  workspaceId?: string | null;
};

export class AdminAuditAccessError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = "AdminAuditAccessError";
    this.statusCode = statusCode;
  }
}

const SENSITIVE_KEY_PATTERN =
  /pass|secret|token|apikey|api_key|authorization|cookie|cpf|tax_id|private|credential|hash/i;

function sanitizeStringValue(raw: string): string {
  // Mask raw 11-digit CPF patterns (e.g. 123.456.789-00 or 12345678900)
  const masked = raw
    .replace(/\b(\d{3})\.(\d{3})\.(\d{3})-(\d{2})\b/g, "$1.***.***-$4")
    .replace(/\b(\d{3})(\d{6})(\d{2})\b/g, "$1******$3")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/sk_[A-Za-z0-9_-]+/gi, "sk_[REDACTED]")
    .replace(/whsec_[A-Za-z0-9_-]+/gi, "whsec_[REDACTED]");
  return masked.length > 240 ? `${masked.slice(0, 237)}...` : masked;
}

/**
 * Remove qualquer chave sensível e mascara CPFs/segredos antes de gravar em `admin_audit_logs`.
 */
export function sanitizeAuditMetadata(
  input: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!input || typeof input !== "object") {
    return {};
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value === "string") {
      out[key] = sanitizeStringValue(value);
    } else if (typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value.slice(0, 20).map((item) => {
        if (typeof item === "string") return sanitizeStringValue(item);
        if (typeof item === "number" || typeof item === "boolean") return item;
        return String(item).slice(0, 80);
      });
    } else if (typeof value === "object") {
      out[key] = sanitizeAuditMetadata(value as Record<string, unknown>);
    }
  }
  return out;
}

export function formatAdminAuditDescription(row: {
  action: string;
  metadata?: Record<string, unknown>;
  resourceId: string | null;
  resourceLabel: string | null;
  resourceType: string;
}): string {
  const label = row.resourceLabel || row.resourceId || "";
  const suffix = label ? ` "${label}"` : "";

  switch (row.action) {
    // Acesso a documentos sensíveis (LGPD)
    case "document.pdf_viewed":
      return `Visualizou PDF do envelope${suffix}`;
    case "document.pdf_downloaded":
      return `Baixou PDF assinado do envelope${suffix}`;
    case "document.certificate_downloaded":
      return `Baixou certificado completo de auditoria do envelope${suffix}`;
    case "document.attachment_viewed":
      return `Visualizou anexo do signatário${suffix}`;
    case "document.attachment_downloaded":
      return `Baixou anexo do signatário${suffix}`;
    case "batch.zip_exported":
      return `Exportou pacote ZIP do lote${suffix}`;
    case "batch.audit_csv_exported":
      return `Exportou relatório de auditoria CSV do lote${suffix}`;
    case "audit.csv_exported":
      return "Exportou relatório CSV da Trilha de Auditoria (LGPD)";

    // Segurança / Autenticação
    case "auth.login_succeeded":
      return "Realizou login no painel administrativo";
    case "auth.login_failed":
      return `Tentativa de login falhou${suffix}`;

    // Empresas e Departamentos
    case "company.created":
      return `Criou a empresa${suffix}`;
    case "company.updated":
      return `Atualizou dados da empresa${suffix}`;
    case "company.deactivated":
      return `Desativou a empresa${suffix}`;
    case "department.created":
      return `Criou o departamento${suffix}`;
    case "department.updated":
      return `Atualizou o departamento${suffix}`;

    // Usuários e Perfis
    case "user.created":
      return `Cadastrou o usuário${suffix}`;
    case "user.updated":
      return `Alterou perfil ou permissões de${suffix}`;
    case "user.deactivated":
      return `Desativou o usuário${suffix}`;
    case "user.password_reset":
      return `Redefiniu a senha de${suffix}`;

    // Chaves de API, Âncoras, Webhooks e Alertas
    case "api_key.created":
      return `Criou chave de API${suffix}`;
    case "api_key.revoked":
      return `Revogou chave de API${suffix}`;
    case "anchor_rule.created":
      return `Criou regra no Motor de Âncoras${suffix}`;
    case "anchor_rule.updated":
      return `Atualizou regra no Motor de Âncoras${suffix}`;
    case "anchor_rule.deleted":
      return `Removeu regra do Motor de Âncoras${suffix}`;
    case "webhook.created":
      return `Cadastrou webhook${suffix}`;
    case "webhook.updated":
      return `Atualizou webhook${suffix}`;
    case "webhook.deleted":
      return `Removeu webhook${suffix}`;
    case "webhook.delivery_resent":
      return `Reenviou manualmente entrega de webhook${suffix}`;
    case "webhook.deliveries_reprocessed":
      return `Reprocessou em lote entregas de webhook com falha${suffix}`;
    case "alerts.config_updated":
      return `Atualizou configurações de Alertas Operacionais${suffix}`;
    case "alerts.test_sent":
      return `Disparou alerta operacional de teste${suffix}`;

    // Operação crítica
    case "envelope.voided":
      return `Cancelou o envelope${suffix}`;
    case "envelope.extended":
      return `Prorrogou prazo do envelope${suffix}`;
    case "batch.reminders_sent":
      return `Disparou lembretes em massa no lote${suffix}`;
    default:
      return `${row.action}${suffix}`;
  }
}

async function resolveActorDetails(
  actorUserId: string | null | undefined,
  providedName: string | null | undefined,
  providedRole: string | null | undefined,
  database: DbExecutor,
): Promise<{ name: string; role: string }> {
  if (providedName && providedRole) {
    return { name: providedName, role: providedRole };
  }
  if (!actorUserId) {
    return {
      name: providedName || "Sistema",
      role: providedRole || "system",
    };
  }

  try {
    const userRow = await queryOne<{ name: string | null; email: string | null; role: string | null }>(
      database,
      `SELECT name, email, role FROM public."user" WHERE id = $1 LIMIT 1`,
      [actorUserId],
    );
    const isGlobal = await isAdminUser(actorUserId, database).catch(() => false);
    return {
      name: providedName || userRow?.name || userRow?.email || "Usuário",
      role:
        providedRole ||
        (isGlobal ? "admin_global" : userRow?.role || "member"),
    };
  } catch {
    return {
      name: providedName || "Usuário",
      role: providedRole || "member",
    };
  }
}

async function resolveCompanyIdFromWorkspace(
  workspaceId: string | null | undefined,
  database: DbExecutor,
): Promise<string | null> {
  if (!workspaceId) return null;
  try {
    const row = await queryOne<{ companyId: string | null }>(
      database,
      `SELECT company_id AS "companyId" FROM public.workspaces WHERE id = $1 LIMIT 1`,
      [workspaceId],
    );
    return row?.companyId ?? null;
  } catch {
    return null;
  }
}

/**
 * Grava um registro imutável (somente inserção) na trilha `admin_audit_logs`.
 * Nunca lança erro para o chamador para não interromper operações principais.
 */
export async function recordAdminAuditLog(
  input: AdminAuditLogInput,
  database: DbExecutor = getDb(),
): Promise<void> {
  try {
    const [actor, resolvedCompanyId] = await Promise.all([
      resolveActorDetails(
        input.actorUserId,
        input.actorName,
        input.actorRole,
        database,
      ),
      input.companyId
        ? Promise.resolve(input.companyId)
        : resolveCompanyIdFromWorkspace(input.workspaceId, database),
    ]);

    const id = `aal_${randomUUID()}`;
    const occurredAt = Math.floor(Date.now() / 1000);
    const safeMetadata = sanitizeAuditMetadata(input.metadata);
    const safeLabel = input.resourceLabel
      ? sanitizeStringValue(input.resourceLabel)
      : null;

    await database.query(
      `
        INSERT INTO public.admin_audit_logs (
          id,
          occurred_at,
          actor_user_id,
          actor_name,
          actor_role,
          company_id,
          workspace_id,
          action,
          category,
          resource_type,
          resource_id,
          resource_label,
          ip_address,
          metadata_json
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb
        )
      `,
      [
        id,
        occurredAt,
        input.actorUserId ?? null,
        actor.name,
        actor.role,
        resolvedCompanyId,
        input.workspaceId ?? null,
        input.action,
        input.category,
        input.resourceType,
        input.resourceId ?? null,
        safeLabel,
        input.ipAddress ?? null,
        JSON.stringify(safeMetadata),
      ],
    );
  } catch (error) {
    if (!isMissingSchemaError(error)) {
      console.error("[admin-audit] Falha ao gravar registro de auditoria:", {
        action: input.action,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export async function resolveAuditActorScope(
  actorUserId: string,
  database: DbExecutor = getDb(),
): Promise<{
  allowedCompanyIds: string[];
  isGlobalAdmin: boolean;
}> {
  const isGlobal = await isAdminUser(actorUserId, database);
  if (isGlobal) {
    return { allowedCompanyIds: [], isGlobalAdmin: true };
  }

  const adminRows = await queryMany<{ companyId: string }>(
    database,
    `
      SELECT company_id AS "companyId"
      FROM public.company_members
      WHERE user_id = $1 AND role = 'company_admin'
    `,
    [actorUserId],
  ).catch(() => []);
  if (adminRows.length === 0) {
    throw new AdminAuditAccessError(
      "Acesso restrito a Administradores Gerais e Administradores de Empresa.",
      403,
    );
  }

  return {
    allowedCompanyIds: adminRows.map((c) => c.companyId),
    isGlobalAdmin: false,
  };
}

type AuditLogRow = {
  action: string;
  actorName: string;
  actorRole: string;
  actorUserId: string | null;
  category: string;
  companyId: string | null;
  companyName: string | null;
  id: string;
  ipAddress: string | null;
  metadataJson: unknown;
  occurredAt: number | string;
  resourceId: string | null;
  resourceLabel: string | null;
  resourceType: string;
  workspaceId: string | null;
  workspaceName: string | null;
};

export async function listAdminAuditLogs(
  actorUserId: string,
  filters: ListAdminAuditLogsFilters = {},
  database: DbExecutor = getDb(),
): Promise<{
  items: AdminAuditLogRecord[];
  total: number;
}> {
  const scope = await resolveAuditActorScope(actorUserId, database);

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (!scope.isGlobalAdmin) {
    params.push(scope.allowedCompanyIds);
    conditions.push(`l.company_id = ANY($${params.length}::text[])`);
  }

  if (filters.companyId && filters.companyId !== "ALL") {
    if (
      !scope.isGlobalAdmin &&
      !scope.allowedCompanyIds.includes(filters.companyId)
    ) {
      throw new AdminAuditAccessError(
        "Você não tem permissão para consultar auditoria desta empresa.",
        403,
      );
    }
    params.push(filters.companyId);
    conditions.push(`l.company_id = $${params.length}`);
  }

  if (filters.workspaceId && filters.workspaceId !== "ALL") {
    params.push(filters.workspaceId);
    conditions.push(`l.workspace_id = $${params.length}`);
  }

  if (filters.actorUserId && filters.actorUserId !== "ALL") {
    params.push(filters.actorUserId);
    conditions.push(`l.actor_user_id = $${params.length}`);
  }

  if (filters.category && filters.category !== "ALL") {
    params.push(filters.category);
    conditions.push(`l.category = $${params.length}`);
  }

  if (filters.from && Number.isFinite(filters.from)) {
    params.push(Math.floor(filters.from));
    conditions.push(`l.occurred_at >= $${params.length}`);
  }

  if (filters.to && Number.isFinite(filters.to)) {
    params.push(Math.floor(filters.to));
    conditions.push(`l.occurred_at <= $${params.length}`);
  }

  if (filters.search && filters.search.trim()) {
    params.push(`%${filters.search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(l.actor_name ILIKE $${idx} OR l.action ILIKE $${idx} OR COALESCE(l.resource_label, '') ILIKE $${idx} OR COALESCE(l.resource_id, '') ILIKE $${idx})`,
    );
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
  const offset = Math.max(0, filters.offset ?? 0);

  try {
    const countRow = await queryOne<{ total: string | number }>(
      database,
      `SELECT COUNT(*)::int AS total FROM public.admin_audit_logs l ${whereClause}`,
      params,
    );

    const listParams = [...params, limit, offset];
    const rows = await queryMany<AuditLogRow>(
      database,
      `
        SELECT
          l.id,
          l.occurred_at AS "occurredAt",
          l.actor_user_id AS "actorUserId",
          l.actor_name AS "actorName",
          l.actor_role AS "actorRole",
          l.company_id AS "companyId",
          c.name AS "companyName",
          l.workspace_id AS "workspaceId",
          w.name AS "workspaceName",
          l.action,
          l.category,
          l.resource_type AS "resourceType",
          l.resource_id AS "resourceId",
          l.resource_label AS "resourceLabel",
          l.ip_address AS "ipAddress",
          l.metadata_json AS "metadataJson"
        FROM public.admin_audit_logs l
        LEFT JOIN public.companies c ON c.id = l.company_id
        LEFT JOIN public.workspaces w ON w.id = l.workspace_id
        ${whereClause}
        ORDER BY l.occurred_at DESC
        LIMIT $${listParams.length - 1}
        OFFSET $${listParams.length}
      `,
      listParams,
    );

    const items: AdminAuditLogRecord[] = rows.map((row) => {
      const metadata =
        row.metadataJson && typeof row.metadataJson === "object"
          ? (row.metadataJson as Record<string, unknown>)
          : {};
      return {
        action: row.action,
        actorName: row.actorName,
        actorRole: row.actorRole,
        actorUserId: row.actorUserId,
        category: (row.category as AdminAuditCategory) || "security",
        companyId: row.companyId,
        companyName: row.companyName,
        description: formatAdminAuditDescription({
          action: row.action,
          metadata,
          resourceId: row.resourceId,
          resourceLabel: row.resourceLabel,
          resourceType: row.resourceType,
        }),
        id: row.id,
        ipAddress: row.ipAddress,
        metadata,
        occurredAt: Number(row.occurredAt) || 0,
        resourceId: row.resourceId,
        resourceLabel: row.resourceLabel,
        resourceType: row.resourceType,
        workspaceId: row.workspaceId,
        workspaceName: row.workspaceName,
      };
    });

    return {
      items,
      total: Number(countRow?.total) || 0,
    };
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return { items: [], total: 0 };
    }
    throw error;
  }
}

function escapeCsvCell(value: string | null | undefined): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportAdminAuditLogsCsv(
  actorUserId: string,
  filters: ListAdminAuditLogsFilters = {},
  database: DbExecutor = getDb(),
): Promise<string> {
  const { items } = await listAdminAuditLogs(
    actorUserId,
    { ...filters, limit: 2000, offset: 0 },
    database,
  );

  const header = [
    "Data/Hora (UTC)",
    "Autor",
    "Perfil",
    "Empresa",
    "Departamento",
    "Categoria",
    "Ação",
    "Descrição",
    "Recurso",
    "Endereço IP",
  ]
    .map(escapeCsvCell)
    .join(";");

  const lines = items.map((item) => {
    const iso = item.occurredAt
      ? new Date(item.occurredAt * 1000).toISOString()
      : "";
    return [
      iso,
      item.actorName,
      item.actorRole,
      item.companyName || "Global",
      item.workspaceName || "—",
      item.category,
      item.action,
      item.description,
      item.resourceLabel || item.resourceId || "—",
      item.ipAddress || "—",
    ]
      .map(escapeCsvCell)
      .join(";");
  });

  return `\uFEFF${[header, ...lines].join("\r\n")}`;
}
