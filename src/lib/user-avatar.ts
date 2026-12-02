import { createHash } from "node:crypto";

import { sniffLogoContentType } from "./brand-logo.ts";
import type { LogoContentType } from "./branding.ts";
import { getDb, queryOne, type DbExecutor } from "./db/connection.ts";
import { isMissingSchemaError } from "./settings.ts";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

export class UserAvatarError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "UserAvatarError";
    this.statusCode = statusCode;
  }
}

export type StoredUserAvatar = {
  bytes: Uint8Array;
  contentType: LogoContentType;
  updatedAt: string | null;
};

const EXT_BY_MIME: Record<LogoContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function buildUserAvatarPath(
  userId: string,
  version?: string | number | Date | null,
): string {
  const base = `/api/users/${encodeURIComponent(userId)}/avatar`;
  if (!version) {
    return base;
  }
  const v =
    version instanceof Date
      ? String(Math.floor(version.getTime() / 1000))
      : String(version);
  return `${base}?v=${encodeURIComponent(v)}`;
}

export function checkAvatarUpload(bytes: Uint8Array): LogoContentType {
  if (bytes.length === 0) {
    throw new UserAvatarError("Escolha uma imagem para enviar.");
  }

  if (bytes.length > MAX_AVATAR_BYTES) {
    throw new UserAvatarError("A foto de perfil deve ter no máximo 2 MB.", 413);
  }

  const contentType = sniffLogoContentType(bytes);
  if (!contentType) {
    throw new UserAvatarError(
      "Formato inválido. Use uma imagem JPEG, PNG ou WebP.",
      400,
    );
  }

  return contentType;
}

export async function saveUserAvatar(
  userId: string,
  bytes: Uint8Array,
  database: DbExecutor = getDb(),
): Promise<{ avatarKey: string; avatarUrl: string }> {
  const contentType = checkAvatarUpload(bytes);
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const ext = EXT_BY_MIME[contentType];
  const avatarKey = `avatars/${userId}/${hash}.${ext}`;

  await database.query(
    `
      UPDATE public."user"
      SET
        avatar_key = $1,
        avatar_content_type = $2,
        avatar_data = $3,
        avatar_updated_at = now()
      WHERE id = $4
    `,
    [avatarKey, contentType, Buffer.from(bytes), userId],
  );

  return {
    avatarKey,
    avatarUrl: buildUserAvatarPath(userId, hash),
  };
}

export async function removeUserAvatar(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<void> {
  await database.query(
    `
      UPDATE public."user"
      SET
        avatar_key = NULL,
        avatar_content_type = NULL,
        avatar_data = NULL,
        avatar_updated_at = now()
      WHERE id = $1
    `,
    [userId],
  );
}

export async function getUserAvatarUrl(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<string | null> {
  try {
    const row = await queryOne<{
      avatarKey: string | null;
      avatarUpdatedAt: string | Date | null;
    }>(
      database,
      `
        SELECT
          avatar_key AS "avatarKey",
          avatar_updated_at AS "avatarUpdatedAt"
        FROM public."user"
        WHERE id = $1
        LIMIT 1
      `,
      [userId],
    );

    if (!row?.avatarKey) {
      return null;
    }

    return buildUserAvatarPath(userId, row.avatarUpdatedAt ?? row.avatarKey);
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }
    throw error;
  }
}

export async function readUserAvatar(
  userId: string,
  database: DbExecutor = getDb(),
): Promise<StoredUserAvatar | null> {
  try {
    const row = await queryOne<{
      avatarContentType: LogoContentType | null;
      avatarData: Buffer | null;
      avatarUpdatedAt: string | Date | null;
    }>(
      database,
      `
        SELECT
          avatar_content_type AS "avatarContentType",
          avatar_data AS "avatarData",
          avatar_updated_at AS "avatarUpdatedAt"
        FROM public."user"
        WHERE id = $1
        LIMIT 1
      `,
      [userId],
    );

    if (!row?.avatarData || !row.avatarContentType) {
      return null;
    }

    return {
      bytes: new Uint8Array(row.avatarData),
      contentType: row.avatarContentType,
      updatedAt: row.avatarUpdatedAt ? String(row.avatarUpdatedAt) : null,
    };
  } catch (error) {
    if (isMissingSchemaError(error)) {
      return null;
    }
    throw error;
  }
}
