/**
 * Next.js server startup hook (runs once per Node.js server instance before
 * handling requests). Delegates to `boot-migrations.ts` only in Node.js so
 * Edge bundles never import Node-only modules.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { warnMissingTrustedProxyHeaderOnce } = await import("./lib/client-ip");
    warnMissingTrustedProxyHeaderOnce();
    const { runBootMigrations } = await import("./lib/db/boot-migrations");
    await runBootMigrations();
  }
}
