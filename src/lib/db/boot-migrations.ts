import { existsSync } from "node:fs";
import path from "node:path";

import { resolveMigrationDatabaseUrl } from "../../../db/database-url.mjs";
import { runMigrations } from "../../../db/migrate.mjs";

/**
 * Applies any pending idempotent SQL migrations in `db/migrations/*.sql`
 * once at Node.js server boot using PostgreSQL advisory locks.
 */
export async function runBootMigrations(): Promise<void> {
  try {
    const target = resolveMigrationDatabaseUrl();
    if (!target) {
      console.warn(
        "[instrumentation] DATABASE_URL não configurada; pulando migrações automáticas no boot.",
      );
      return;
    }

    const migrationsDir = path.join(
      /* turbopackIgnore: true */ process.cwd(),
      "db",
      "migrations",
    );
    if (!existsSync(migrationsDir)) {
      console.warn(
        `[instrumentation] Diretório de migrações não encontrado em ${migrationsDir}; pulando.`,
      );
      return;
    }

    const result = await runMigrations({
      connectionString: target.value,
      migrationsDir,
    });

    if (result.applied.length > 0) {
      console.log(
        `[instrumentation] Migrações aplicadas no boot: ${result.applied.join(", ")} (${String(result.applied.length)}/${String(result.total)}).`,
      );
    }
  } catch (err) {
    const pgErr = err as {
      code?: string;
      detail?: string;
      message?: string;
      stack?: string;
    };
    console.error("[instrumentation] falha ao executar migrações no boot:", {
      code: pgErr?.code,
      detail: pgErr?.detail,
      message: pgErr?.message ?? String(err),
      stack: pgErr?.stack,
    });
  }
}
