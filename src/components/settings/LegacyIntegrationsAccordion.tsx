"use client";

import { useEffect, useState } from "react";

import type { ApiKeySummary } from "@/lib/api-keys";
import type { WebhookEndpoint } from "@/lib/webhooks/endpoints";

export function LegacyIntegrationsAccordion() {
  const [legacyKeys, setLegacyKeys] = useState<ApiKeySummary[]>([]);
  const [legacyWebhooks, setLegacyWebhooks] = useState<WebhookEndpoint[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const [keysRes, hooksRes] = await Promise.all([
          fetch("/api/admin/api-keys", { cache: "no-store" }),
          fetch("/api/admin/webhooks", { cache: "no-store" }),
        ]);
        const keysPayload = (await keysRes.json().catch(() => null)) as {
          keys?: ApiKeySummary[];
        } | null;
        const hooksPayload = (await hooksRes.json().catch(() => null)) as {
          endpoints?: WebhookEndpoint[];
        } | null;

        if (!cancelled) {
          // Only show legacy global keys (sdk_...) that are not yet revoked
          const activeLegacyKeys = (keysPayload?.keys ?? []).filter(
            (key) => key.prefix.startsWith("sdk_") && key.revokedAt === null,
          );
          setLegacyKeys(activeLegacyKeys);
          setLegacyWebhooks(hooksPayload?.endpoints ?? []);
          setLoaded(true);
        }
      } catch {
        if (!cancelled) {
          setLoaded(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  async function revokeLegacyKey(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/api-keys/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        setError("Não foi possível revogar a chave legada.");
        return;
      }
      setLegacyKeys((current) => current.filter((item) => item.id !== id));
    } finally {
      setBusyId(null);
    }
  }

  async function deleteLegacyWebhook(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/webhooks/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        setError("Não foi possível remover o webhook legado.");
        return;
      }
      setLegacyWebhooks((current) => current.filter((item) => item.id !== id));
    } finally {
      setBusyId(null);
    }
  }

  if (!loaded || (legacyKeys.length === 0 && legacyWebhooks.length === 0)) {
    return null;
  }

  return (
    <details className="rounded-2xl border border-(--border) bg-(--surface)/40 p-4">
      <summary className="cursor-pointer text-sm font-bold text-(--fg)">
        Integrações Legadas (Depreciado — somente leitura/revogação)
      </summary>

      <div className="mt-4 space-y-5 border-t border-(--border) pt-4 text-sm">
        <p className="text-xs leading-5 text-(--secondary)">
          Chaves globais (<code>sdk_…</code>) e webhooks globais foram
          substituídos por chaves (<code>sk_live_…</code>) e webhooks isolados
          por empresa em <strong>Desenvolvedores</strong>. Os registros abaixo
          permanecem funcionais apenas para transição e podem ser revogados a
          qualquer momento.
        </p>

        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        {legacyKeys.length > 0 ? (
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
              Chaves globais legadas ({legacyKeys.length})
            </h4>
            <ul className="space-y-2">
              {legacyKeys.map((key) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-(--border) bg-(--paper) px-3.5 py-2.5"
                  key={key.id}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-(--fg)">
                      {key.name}
                    </p>
                    <p className="font-mono text-xs text-(--tertiary)">
                      {key.prefix}… · escopo: {key.scope}
                    </p>
                  </div>
                  <button
                    className="btn-quiet btn-quiet-danger h-8 px-3 text-xs"
                    disabled={busyId === key.id}
                    onClick={() => void revokeLegacyKey(key.id)}
                    type="button"
                  >
                    {busyId === key.id ? "Revogando..." : "Revogar"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {legacyWebhooks.length > 0 ? (
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-(--tertiary)">
              Webhooks globais legados ({legacyWebhooks.length})
            </h4>
            <ul className="space-y-2">
              {legacyWebhooks.map((endpoint) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-(--border) bg-(--paper) px-3.5 py-2.5"
                  key={endpoint.id}
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-semibold text-(--fg)">
                      {endpoint.url}
                    </p>
                    {endpoint.description ? (
                      <p className="truncate text-xs text-(--tertiary)">
                        {endpoint.description}
                      </p>
                    ) : null}
                  </div>
                  <button
                    className="btn-quiet btn-quiet-danger h-8 px-3 text-xs"
                    disabled={busyId === endpoint.id}
                    onClick={() => void deleteLegacyWebhook(endpoint.id)}
                    type="button"
                  >
                    {busyId === endpoint.id ? "Removendo..." : "Remover"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
