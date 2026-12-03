import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { z } from "zod";

import {
  type DbExecutor,
  type DbPool,
  getDb,
  queryMany,
  queryOne,
  withTransaction,
} from "./db/connection.ts";
import { createEmailService } from "./services/email.ts";
import { escapeHtml } from "./utils/html.ts";
import { resolveAppUrl } from "./utils/env.ts";
import { requireWorkspacePermission } from "./workspace-rbac.ts";
import {
  getEffectiveWorkspaceSettings,
  type EffectiveWorkspaceSettings,
} from "./workspace-settings.ts";
import { WorkspaceError } from "./workspaces.ts";

export type WorkspaceInvitationStatus =
  | "accepted"
  | "expired"
  | "pending"
  | "revoked";

export type WorkspaceInvitationRecord = {
  acceptedAt: string | null;
  createdAt: string;
  email: string;
  expiresAt: string;
  id: string;
  invitedBy: string | null;
  invitedByName: string | null;
  inviteUrl: string | null;
  revokedAt: string | null;
  roleId: string;
  roleName: string;
  status: WorkspaceInvitationStatus;
  workspaceId: string;
};

export type PublicInvitationView = {
  branding: {
    brandColor: string | null;
    logoUrl: string | null;
    organizationName: string;
    supportAddress: string | null;
  };
  existingAccount: boolean;
  invitation: {
    email: string;
    expiresAt: string;
    id: string;
    invitedByName: string | null;
    roleDescription: string | null;
    roleName: string;
    workspaceId: string;
    workspaceName: string;
  } | null;
  status: WorkspaceInvitationStatus | "not_found";
};

export const createInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Informe um endereço de e-mail válido."),
  roleId: z.string().trim().min(1, "Selecione um perfil de acesso."),
});

export const acceptNewAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe seu nome completo.")
    .max(120, "O nome pode ter no máximo 120 caracteres."),
  password: z
    .string()
    .min(8, "A senha deve ter pelo menos 8 caracteres.")
    .max(128, "A senha pode ter no máximo 128 caracteres."),
});

function buildInviteUrl(token: string): string {
  const base = (resolveAppUrl()?.trim() ?? "").replace(/\/+$/, "");
  return base ? `${base}/invite/${token}` : `/invite/${token}`;
}

function computeInvitationStatus(row: {
  acceptedAt: Date | string | null;
  expiresAt: Date | string;
  revokedAt: Date | string | null;
}): WorkspaceInvitationStatus {
  if (row.acceptedAt) {
    return "accepted";
  }
  if (row.revokedAt) {
    return "revoked";
  }
  const expiresMs = new Date(row.expiresAt).getTime();
  if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
    return "expired";
  }
  return "pending";
}

function toIso(value: Date | string | null): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function sendInvitationEmail({
  effective,
  inviteUrl,
  invitedByName,
  roleName,
  toEmail,
  workspaceName,
}: {
  effective: EffectiveWorkspaceSettings;
  inviteUrl: string;
  invitedByName: string | null;
  roleName: string;
  toEmail: string;
  workspaceName: string;
}): Promise<{ emailSent: boolean; emailWarning: string | null }> {
  try {
    const emailService = createEmailService({
      workspaceId: effective.workspaceId,
    });
    const orgName = effective.organizationName || workspaceName || effective.productName;
    const brandColor = effective.brandColor || "#4f46e5";
    const appBase = (resolveAppUrl()?.trim() ?? "").replace(/\/+$/, "");
    const logoAbsUrl =
      effective.logoUrl && appBase
        ? effective.logoUrl.startsWith("http")
          ? effective.logoUrl
          : `${appBase}${effective.logoUrl}`
        : null;

    const inviterLine = invitedByName
      ? `${escapeHtml(invitedByName)} convidou você para participar de`
      : "Você foi convidado(a) para participar de";

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a;">
        ${
          logoAbsUrl
            ? `<div style="margin-bottom: 20px;"><img src="${escapeHtml(logoAbsUrl)}" alt="${escapeHtml(orgName)}" style="max-height: 44px; max-width: 180px; object-fit: contain;" /></div>`
            : `<p style="font-size: 18px; font-weight: 800; margin: 0 0 20px 0; color: #0f172a;">${escapeHtml(orgName)}</p>`
        }
        <h1 style="font-size: 20px; font-weight: 700; margin: 0 0 12px 0;">Convite para acessar ${escapeHtml(orgName)}</h1>
        <p style="font-size: 15px; line-height: 1.6; color: #334155; margin: 0 0 16px 0;">
          ${inviterLine} <strong>${escapeHtml(orgName)}</strong> com o perfil <strong>${escapeHtml(roleName)}</strong>.
        </p>
        <div style="margin: 24px 0;">
          <a href="${escapeHtml(inviteUrl)}" style="display: inline-block; background: ${escapeHtml(brandColor)}; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 22px; border-radius: 10px;">
            Aceitar convite
          </a>
        </div>
        <p style="font-size: 13px; line-height: 1.5; color: #64748b; margin: 0 0 8px 0;">
          Se o botão não funcionar, copie e cole este link no navegador:
        </p>
        <p style="font-size: 12px; word-break: break-all; color: #475569; margin: 0 0 20px 0;">
          ${escapeHtml(inviteUrl)}
        </p>
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">
          Este convite expira em 7 dias.${
            effective.supportAddress
              ? ` Em caso de dúvidas, responda para ${escapeHtml(effective.supportAddress)}.`
              : ""
          }
        </p>
      </div>
    `.trim();

    const text = [
      `Convite para acessar ${orgName}`,
      "",
      `${invitedByName ? `${invitedByName} convidou você` : "Você foi convidado(a)"} para participar de ${orgName} com o perfil ${roleName}.`,
      "",
      `Aceite seu convite em: ${inviteUrl}`,
      "",
      "Este convite expira em 7 dias.",
    ].join("\n");

    await emailService.send({
      htmlBody: html,
      subject: `Convite para acessar ${orgName}`,
      template: "email_verification",
      textBody: text,
      to: toEmail,
    });

    return { emailSent: true, emailWarning: null };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Não foi possível enviar o e-mail de convite.";
    console.warn("[invitations] Falha ao enviar e-mail de convite:", message);
    return {
      emailSent: false,
      emailWarning:
        "Convite criado, mas o envio automático de e-mail falhou. Copie o link abaixo e envie manualmente.",
    };
  }
}

export async function listWorkspaceInvitations(
  actorUserId: string,
  workspaceId: string,
  database: DbExecutor = getDb(),
): Promise<WorkspaceInvitationRecord[]> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const rows = await queryMany<{
    acceptedAt: Date | string | null;
    createdAt: Date | string;
    email: string;
    expiresAt: Date | string;
    id: string;
    invitedBy: string | null;
    invitedByName: string | null;
    revokedAt: Date | string | null;
    roleId: string;
    roleName: string;
    token: string;
    workspaceId: string;
  }>(
    database,
    `
      SELECT
        i.id,
        i.workspace_id AS "workspaceId",
        i.email,
        i.role_id AS "roleId",
        wr.name AS "roleName",
        i.token,
        i.invited_by AS "invitedBy",
        u.name AS "invitedByName",
        i.expires_at AS "expiresAt",
        i.accepted_at AS "acceptedAt",
        i.revoked_at AS "revokedAt",
        i.created_at AS "createdAt"
      FROM public.workspace_invitations i
      JOIN public.workspace_roles wr ON wr.id = i.role_id
      LEFT JOIN public."user" u ON u.id = i.invited_by
      WHERE i.workspace_id = $1
        AND i.accepted_at IS NULL
        AND (i.revoked_at IS NULL OR i.created_at >= now() - interval '30 days')
      ORDER BY (i.revoked_at IS NULL AND i.expires_at > now()) DESC, i.created_at DESC
      LIMIT 50
    `,
    [workspaceId],
  );

  return rows.map((row) => {
    const status = computeInvitationStatus(row);
    return {
      acceptedAt: toIso(row.acceptedAt),
      createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
      email: row.email,
      expiresAt: toIso(row.expiresAt) ?? new Date().toISOString(),
      id: row.id,
      invitedBy: row.invitedBy,
      invitedByName: row.invitedByName,
      inviteUrl: status === "pending" ? buildInviteUrl(row.token) : null,
      revokedAt: toIso(row.revokedAt),
      roleId: row.roleId,
      roleName: row.roleName,
      status,
      workspaceId: row.workspaceId,
    };
  });
}

export async function createWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  rawInput: unknown,
  database: DbPool = getDb(),
): Promise<{
  emailSent: boolean;
  emailWarning: string | null;
  invitation: WorkspaceInvitationRecord;
  inviteUrl: string;
}> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const parsed = createInvitationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Dados do convite inválidos.",
      400,
    );
  }

  const email = parsed.data.email;
  const roleId = parsed.data.roleId;

  const [roleRow, workspaceRow, inviterRow, existingMember] = await Promise.all([
    queryOne<{ id: string; name: string }>(
      database,
      `SELECT id, name FROM public.workspace_roles WHERE id = $1 AND workspace_id = $2 LIMIT 1`,
      [roleId, workspaceId],
    ),
    queryOne<{ id: string; name: string }>(
      database,
      `SELECT id, name FROM public.workspaces WHERE id = $1 LIMIT 1`,
      [workspaceId],
    ),
    queryOne<{ name: string | null }>(
      database,
      `SELECT name FROM public."user" WHERE id = $1 LIMIT 1`,
      [actorUserId],
    ),
    queryOne<{ userId: string }>(
      database,
      `
        SELECT wm.user_id AS "userId"
        FROM public.workspace_members wm
        JOIN public."user" u ON u.id = wm.user_id
        WHERE wm.workspace_id = $1 AND lower(u.email) = $2
        LIMIT 1
      `,
      [workspaceId, email],
    ),
  ]);

  if (!workspaceRow) {
    throw new WorkspaceError("Empresa / departamento não encontrado.", 404);
  }

  if (!roleRow) {
    throw new WorkspaceError(
      "O perfil selecionado não pertence a esta empresa.",
      400,
    );
  }

  if (existingMember) {
    throw new WorkspaceError(
      "Este e-mail já pertence a um membro ativo desta empresa.",
      409,
    );
  }

  const id = `inv_${randomUUID()}`;
  const token = randomBytes(32).toString("hex");

  const inserted = await withTransaction(async (tx) => {
    // Revoke any previous pending invitations for the same (workspace_id, email)
    await tx.query(
      `
        UPDATE public.workspace_invitations
        SET revoked_at = now()
        WHERE workspace_id = $1
          AND email = $2
          AND accepted_at IS NULL
          AND revoked_at IS NULL
      `,
      [workspaceId, email],
    );

    return queryOne<{ createdAt: Date; expiresAt: Date }>(
      tx,
      `
        INSERT INTO public.workspace_invitations (
          id, workspace_id, email, role_id, token, invited_by, expires_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, now() + interval '7 days')
        RETURNING created_at AS "createdAt", expires_at AS "expiresAt"
      `,
      [id, workspaceId, email, roleId, token, actorUserId],
    );
  }, database);

  const inviteUrl = buildInviteUrl(token);
  const effective = await getEffectiveWorkspaceSettings(workspaceId, database);
  const emailResult = await sendInvitationEmail({
    effective,
    inviteUrl,
    invitedByName: inviterRow?.name ?? null,
    roleName: roleRow.name,
    toEmail: email,
    workspaceName: workspaceRow.name,
  });

  const invitation: WorkspaceInvitationRecord = {
    acceptedAt: null,
    createdAt: toIso(inserted?.createdAt ?? new Date()) ?? new Date().toISOString(),
    email,
    expiresAt:
      toIso(inserted?.expiresAt ?? new Date(Date.now() + 7 * 86400 * 1000)) ??
      new Date().toISOString(),
    id,
    invitedBy: actorUserId,
    invitedByName: inviterRow?.name ?? null,
    inviteUrl,
    revokedAt: null,
    roleId: roleRow.id,
    roleName: roleRow.name,
    status: "pending",
    workspaceId,
  };

  return {
    emailSent: emailResult.emailSent,
    emailWarning: emailResult.emailWarning,
    invitation,
    inviteUrl,
  };
}

export async function resendWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  invitationId: string,
  database: DbExecutor = getDb(),
): Promise<{
  emailSent: boolean;
  emailWarning: string | null;
  invitation: WorkspaceInvitationRecord;
  inviteUrl: string;
}> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const existing = await queryOne<{
    acceptedAt: Date | null;
    email: string;
    id: string;
    invitedByName: string | null;
    roleId: string;
    roleName: string;
    workspaceName: string;
  }>(
    database,
    `
      SELECT
        i.id,
        i.email,
        i.role_id AS "roleId",
        wr.name AS "roleName",
        i.accepted_at AS "acceptedAt",
        w.name AS "workspaceName",
        u.name AS "invitedByName"
      FROM public.workspace_invitations i
      JOIN public.workspace_roles wr ON wr.id = i.role_id
      JOIN public.workspaces w ON w.id = i.workspace_id
      LEFT JOIN public."user" u ON u.id = $3
      WHERE i.id = $1 AND i.workspace_id = $2
      LIMIT 1
    `,
    [invitationId, workspaceId, actorUserId],
  );

  if (!existing) {
    throw new WorkspaceError("Convite não encontrado.", 404);
  }

  if (existing.acceptedAt) {
    throw new WorkspaceError("Este convite já foi aceito.", 409);
  }

  const newToken = randomBytes(32).toString("hex");
  const updated = await queryOne<{ createdAt: Date; expiresAt: Date }>(
    database,
    `
      UPDATE public.workspace_invitations
      SET token = $1,
          expires_at = now() + interval '7 days',
          revoked_at = NULL,
          invited_by = $2
      WHERE id = $3 AND workspace_id = $4
      RETURNING created_at AS "createdAt", expires_at AS "expiresAt"
    `,
    [newToken, actorUserId, invitationId, workspaceId],
  );

  const inviteUrl = buildInviteUrl(newToken);
  const effective = await getEffectiveWorkspaceSettings(workspaceId, database);
  const emailResult = await sendInvitationEmail({
    effective,
    inviteUrl,
    invitedByName: existing.invitedByName,
    roleName: existing.roleName,
    toEmail: existing.email,
    workspaceName: existing.workspaceName,
  });

  return {
    emailSent: emailResult.emailSent,
    emailWarning: emailResult.emailWarning,
    invitation: {
      acceptedAt: null,
      createdAt: toIso(updated?.createdAt ?? new Date()) ?? new Date().toISOString(),
      email: existing.email,
      expiresAt:
        toIso(updated?.expiresAt ?? new Date(Date.now() + 7 * 86400 * 1000)) ??
        new Date().toISOString(),
      id: existing.id,
      invitedBy: actorUserId,
      invitedByName: existing.invitedByName,
      inviteUrl,
      revokedAt: null,
      roleId: existing.roleId,
      roleName: existing.roleName,
      status: "pending",
      workspaceId,
    },
    inviteUrl,
  };
}

export async function revokeWorkspaceInvitation(
  actorUserId: string,
  workspaceId: string,
  invitationId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  await requireWorkspacePermission(
    actorUserId,
    workspaceId,
    "workspace.members",
    database,
  );

  const result = await database.query(
    `
      UPDATE public.workspace_invitations
      SET revoked_at = now()
      WHERE id = $1 AND workspace_id = $2 AND accepted_at IS NULL
    `,
    [invitationId, workspaceId],
  );

  if (!result.rowCount) {
    throw new WorkspaceError("Convite não encontrado ou já aceito.", 404);
  }
}

export async function getPublicInvitationByToken(
  token: string,
  database: DbExecutor = getDb(),
): Promise<PublicInvitationView> {
  const row = await queryOne<{
    acceptedAt: Date | null;
    email: string;
    expiresAt: Date;
    id: string;
    invitedByName: string | null;
    revokedAt: Date | null;
    roleDescription: string | null;
    roleId: string;
    roleName: string;
    workspaceId: string;
    workspaceName: string;
  }>(
    database,
    `
      SELECT
        i.id,
        i.workspace_id AS "workspaceId",
        w.name AS "workspaceName",
        i.email,
        i.role_id AS "roleId",
        wr.name AS "roleName",
        wr.description AS "roleDescription",
        u.name AS "invitedByName",
        i.expires_at AS "expiresAt",
        i.accepted_at AS "acceptedAt",
        i.revoked_at AS "revokedAt"
      FROM public.workspace_invitations i
      JOIN public.workspaces w ON w.id = i.workspace_id
      JOIN public.workspace_roles wr ON wr.id = i.role_id
      LEFT JOIN public."user" u ON u.id = i.invited_by
      WHERE i.token = $1
      LIMIT 1
    `,
    [token],
  );

  if (!row) {
    return {
      branding: {
        brandColor: null,
        logoUrl: null,
        organizationName: "SignuDoc",
        supportAddress: null,
      },
      existingAccount: false,
      invitation: null,
      status: "not_found",
    };
  }

  const [effective, existingUser] = await Promise.all([
    getEffectiveWorkspaceSettings(row.workspaceId, database),
    queryOne<{ id: string }>(
      database,
      `SELECT id FROM public."user" WHERE lower(email) = $1 LIMIT 1`,
      [row.email.toLowerCase()],
    ),
  ]);

  const status = computeInvitationStatus(row);

  return {
    branding: {
      brandColor: effective.brandColor,
      logoUrl: effective.logoUrl,
      organizationName: effective.organizationName || row.workspaceName,
      supportAddress: effective.supportAddress,
    },
    existingAccount: Boolean(existingUser),
    invitation: {
      email: row.email,
      expiresAt: toIso(row.expiresAt) ?? new Date().toISOString(),
      id: row.id,
      invitedByName: row.invitedByName,
      roleDescription: row.roleDescription,
      roleName: row.roleName,
      workspaceId: row.workspaceId,
      workspaceName: row.workspaceName,
    },
    status,
  };
}

export async function acceptInvitationForExistingUser(
  token: string,
  userId: string,
  userEmail: string,
  database: DbPool = getDb(),
): Promise<{ workspaceId: string }> {
  return withTransaction(async (tx) => {
    const inv = await queryOne<{
      acceptedAt: Date | null;
      email: string;
      expiresAt: Date;
      id: string;
      revokedAt: Date | null;
      roleId: string;
      roleSlug: string;
      workspaceId: string;
    }>(
      tx,
      `
        SELECT
          i.id,
          i.workspace_id AS "workspaceId",
          i.email,
          i.role_id AS "roleId",
          wr.slug AS "roleSlug",
          i.expires_at AS "expiresAt",
          i.accepted_at AS "acceptedAt",
          i.revoked_at AS "revokedAt"
        FROM public.workspace_invitations i
        JOIN public.workspace_roles wr ON wr.id = i.role_id
        WHERE i.token = $1
        FOR UPDATE OF i
      `,
      [token],
    );

    if (!inv) {
      throw new WorkspaceError("Convite não encontrado.", 404);
    }

    const status = computeInvitationStatus(inv);
    if (status !== "pending") {
      throw new WorkspaceError(
        status === "accepted"
          ? "Este convite já foi aceito."
          : status === "revoked"
            ? "Este convite foi revogado."
            : "Este convite expirou.",
        410,
      );
    }

    if (userEmail.trim().toLowerCase() !== inv.email.trim().toLowerCase()) {
      throw new WorkspaceError(
        `Este convite foi enviado para ${inv.email}. Entre com a conta correta para aceitar.`,
        403,
      );
    }

    const legacyRole = inv.roleSlug === "admin" ? "admin" : "member";
    const now = Math.floor(Date.now() / 1000);

    await tx.query(
      `
        INSERT INTO public.workspace_members (workspace_id, user_id, role, role_id, created_at)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (workspace_id, user_id)
        DO UPDATE SET role = EXCLUDED.role, role_id = EXCLUDED.role_id
      `,
      [inv.workspaceId, userId, legacyRole, inv.roleId, now],
    );

    await tx.query(
      `UPDATE public.workspace_invitations SET accepted_at = now() WHERE id = $1`,
      [inv.id],
    );

    return { workspaceId: inv.workspaceId };
  }, database);
}

export async function acceptInvitationWithNewAccount(
  token: string,
  rawInput: unknown,
  database: DbPool = getDb(),
): Promise<{ email: string; userId: string; workspaceId: string }> {
  const parsed = acceptNewAccountSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new WorkspaceError(
      parsed.error.issues[0]?.message ?? "Verifique os dados informados.",
      400,
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);

  return withTransaction(async (tx) => {
    const inv = await queryOne<{
      acceptedAt: Date | null;
      email: string;
      expiresAt: Date;
      id: string;
      revokedAt: Date | null;
      roleId: string;
      roleSlug: string;
      workspaceId: string;
    }>(
      tx,
      `
        SELECT
          i.id,
          i.workspace_id AS "workspaceId",
          i.email,
          i.role_id AS "roleId",
          wr.slug AS "roleSlug",
          i.expires_at AS "expiresAt",
          i.accepted_at AS "acceptedAt",
          i.revoked_at AS "revokedAt"
        FROM public.workspace_invitations i
        JOIN public.workspace_roles wr ON wr.id = i.role_id
        WHERE i.token = $1
        FOR UPDATE OF i
      `,
      [token],
    );

    if (!inv) {
      throw new WorkspaceError("Convite não encontrado.", 404);
    }

    const status = computeInvitationStatus(inv);
    if (status !== "pending") {
      throw new WorkspaceError(
        status === "accepted"
          ? "Este convite já foi aceito."
          : status === "revoked"
            ? "Este convite foi revogado."
            : "Este convite expirou.",
        410,
      );
    }

    const existingUser = await queryOne<{ id: string }>(
      tx,
      `SELECT id FROM public."user" WHERE lower(email) = $1 LIMIT 1`,
      [inv.email.toLowerCase()],
    );

    if (existingUser) {
      throw new WorkspaceError(
        "Já existe uma conta cadastrada com este e-mail. Faça login para aceitar o convite.",
        409,
      );
    }

    const userId = randomUUID();
    const accountId = randomUUID();
    const nowUnix = Math.floor(Date.now() / 1000);
    const legacyRole = inv.roleSlug === "admin" ? "admin" : "member";

    await tx.query(
      `
        INSERT INTO public."user" (
          id, name, email, "emailVerified", role, "createdAt", "updatedAt"
        )
        VALUES ($1, $2, $3, true, 'user', now(), now())
      `,
      [userId, parsed.data.name, inv.email.toLowerCase()],
    );

    await tx.query(
      `
        INSERT INTO public.account (
          id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt"
        )
        VALUES ($1, $2, 'credential', $2, $3, now(), now())
      `,
      [accountId, userId, passwordHash],
    );

    await tx.query(
      `
        INSERT INTO public.workspace_members (workspace_id, user_id, role, role_id, created_at)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (workspace_id, user_id)
        DO UPDATE SET role = EXCLUDED.role, role_id = EXCLUDED.role_id
      `,
      [inv.workspaceId, userId, legacyRole, inv.roleId, nowUnix],
    );

    await tx.query(
      `UPDATE public.workspace_invitations SET accepted_at = now() WHERE id = $1`,
      [inv.id],
    );

    return {
      email: inv.email.toLowerCase(),
      userId,
      workspaceId: inv.workspaceId,
    };
  }, database);
}
