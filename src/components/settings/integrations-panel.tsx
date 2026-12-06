"use client";

import {
  Check,
  Copy,
  KeyRound,
  Pencil,
  Plug,
  Plus,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { WorkspaceApiKeyRecord } from "@/lib/workspace-api-keys";
import type {
  WorkspaceWebhookDeliveryRecord,
  WorkspaceWebhookEvent,
  WorkspaceWebhookRecord,
} from "@/lib/webhooks";

type WebhookWithDeliveries = WorkspaceWebhookRecord & {
  deliveries: WorkspaceWebhookDeliveryRecord[];
};

type IntegrationsPanelProps = {
  mode?: "all" | "api-keys" | "webhooks";
  onDirtyChange?: (dirty: boolean) => void;
  workspaceName: string;
};

type ActiveTab = "api-keys" | "webhooks";

type Feedback = {
  message: string;
  tone: "error" | "success";
} | null;

const WEBHOOK_EVENT_OPTIONS: Array<{
  description: string;
  label: string;
  value: WorkspaceWebhookEvent;
}> = [
  {
    description: "Disparado quando todos os signatários concluem o documento.",
    label: "envelope.completed (Envelope concluído)",
    value: "envelope.completed",
  },
  {
    description: "Disparado quando um signatário ou aprovador recusa o documento.",
    label: "envelope.declined (Envelope recusado)",
    value: "envelope.declined",
  },
  {
    description: "Disparado quando o prazo de assinatura do envelope expira.",
    label: "envelope.expired (Envelope expirado)",
    value: "envelope.expired",
  },
  {
    description: "Disparado sempre que um participante assina ou aprova.",
    label: "signer.signed (Signatário assinou)",
    value: "signer.signed",
  },
];

function formatUnixPtBr(unix: number | null): string {
  if (!unix) {
    return "Nunca utilizada";
  }

  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(unix * 1000));
  } catch {
    return "—";
  }
}

export function IntegrationsPanel({
  mode = "all",
  onDirtyChange,
  workspaceName,
}: IntegrationsPanelProps) {
  const [internalTab, setInternalTab] = useState<ActiveTab>(
    mode === "webhooks" ? "webhooks" : "api-keys",
  );
  const activeTab: ActiveTab = mode === "all" ? internalTab : mode;
  const [feedback, setFeedback] = useState<Feedback>(null);

  // API keys state
  const [keys, setKeys] = useState<WorkspaceApiKeyRecord[]>([]);
  const [isLoadingKeys, setIsLoadingKeys] = useState(true);
  const [newKeyName, setNewKeyName] = useState("");
  const [isCreatingKey, setIsCreatingKey] = useState(false);
  const [createdTokenModal, setCreatedTokenModal] = useState<{
    name: string;
    token: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Webhooks state
  const [webhooks, setWebhooks] = useState<WebhookWithDeliveries[]>([]);
  const [isLoadingWebhooks, setIsLoadingWebhooks] = useState(true);
  const [newHookName, setNewHookName] = useState("");
  const [newHookUrl, setNewHookUrl] = useState("");
  const [newHookEvents, setNewHookEvents] = useState<WorkspaceWebhookEvent[]>([
    "envelope.completed",
    "signer.signed",
  ]);
  const [isCreatingHook, setIsCreatingHook] = useState(false);
  const [testingHookId, setTestingHookId] = useState<string | null>(null);
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<{
    name: string;
    secret: string;
  } | null>(null);

  // Edit webhook dialog
  const [editingHook, setEditingHook] = useState<WebhookWithDeliveries | null>(
    null,
  );
  const [editHookName, setEditHookName] = useState("");
  const [editHookUrl, setEditHookUrl] = useState("");
  const [editHookEvents, setEditHookEvents] = useState<WorkspaceWebhookEvent[]>(
    [],
  );
  const [isSavingHook, setIsSavingHook] = useState(false);

  const copyText = useCallback(async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 2000);
    } catch {
      // Clipboard unavailable
    }
  }, []);

  const loadKeys = useCallback(async () => {
    setIsLoadingKeys(true);
    try {
      const response = await fetch("/api/integrations/api-keys", {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        keys?: WorkspaceApiKeyRecord[];
      } | null;

      if (!response.ok) {
        setFeedback({
          message:
            payload?.error ?? "Não foi possível carregar as chaves de API.",
          tone: "error",
        });
        return;
      }

      setKeys(payload?.keys ?? []);
    } finally {
      setIsLoadingKeys(false);
    }
  }, []);

  const loadWebhooks = useCallback(async () => {
    setIsLoadingWebhooks(true);
    try {
      const response = await fetch("/api/integrations/webhooks", {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        webhooks?: WebhookWithDeliveries[];
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível carregar os webhooks.",
          tone: "error",
        });
        return;
      }

      setWebhooks(payload?.webhooks ?? []);
    } finally {
      setIsLoadingWebhooks(false);
    }
  }, []);

  useEffect(() => {
    if (mode !== "webhooks") {
      void loadKeys();
    }
    if (mode !== "api-keys") {
      void loadWebhooks();
    }
  }, [loadKeys, loadWebhooks, mode]);

  useEffect(() => {
    if (!onDirtyChange) {
      return;
    }
    const dirty =
      mode === "webhooks"
        ? newHookName.trim().length > 0 || newHookUrl.trim().length > 0
        : mode === "api-keys"
          ? newKeyName.trim().length > 0
          : newKeyName.trim().length > 0 ||
            newHookName.trim().length > 0 ||
            newHookUrl.trim().length > 0;
    onDirtyChange(dirty);
  }, [mode, newHookName, newHookUrl, newKeyName, onDirtyChange]);

  async function handleCreateKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isCreatingKey || !newKeyName.trim()) {
      return;
    }

    setIsCreatingKey(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/integrations/api-keys", {
        body: JSON.stringify({ name: newKeyName.trim() }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        key?: WorkspaceApiKeyRecord;
        token?: string;
      } | null;

      if (!response.ok || !payload?.token) {
        setFeedback({
          message: payload?.error ?? "Não foi possível criar a chave de API.",
          tone: "error",
        });
        return;
      }

      setCreatedTokenModal({
        name: payload.key?.name ?? newKeyName.trim(),
        token: payload.token,
      });
      setNewKeyName("");
      await loadKeys();
    } finally {
      setIsCreatingKey(false);
    }
  }

  async function handleRevokeKey(id: string) {
    setFeedback(null);
    const response = await fetch(
      `/api/integrations/api-keys/${encodeURIComponent(id)}`,
      { method: "PATCH" },
    );
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    if (!response.ok) {
      setFeedback({
        message: payload?.error ?? "Não foi possível revogar a chave de API.",
        tone: "error",
      });
      return;
    }

    setFeedback({
      message: "Chave de API revogada com sucesso.",
      tone: "success",
    });
    await loadKeys();
  }

  async function handleDeleteKey(id: string) {
    setFeedback(null);
    const response = await fetch(
      `/api/integrations/api-keys/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;

    if (!response.ok) {
      setFeedback({
        message: payload?.error ?? "Não foi possível excluir a chave de API.",
        tone: "error",
      });
      return;
    }

    setFeedback({
      message: "Chave de API excluída com sucesso.",
      tone: "success",
    });
    await loadKeys();
  }

  function toggleEvent(
    current: WorkspaceWebhookEvent[],
    value: WorkspaceWebhookEvent,
  ): WorkspaceWebhookEvent[] {
    return current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value];
  }

  async function handleCreateWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      isCreatingHook ||
      !newHookName.trim() ||
      !newHookUrl.trim() ||
      newHookEvents.length === 0
    ) {
      return;
    }

    setIsCreatingHook(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/integrations/webhooks", {
        body: JSON.stringify({
          events: newHookEvents,
          isActive: true,
          name: newHookName.trim(),
          url: newHookUrl.trim(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        webhook?: { name?: string; secret?: string };
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível cadastrar o webhook.",
          tone: "error",
        });
        return;
      }

      if (payload?.webhook?.secret) {
        setRevealedWebhookSecret({
          name: payload.webhook.name ?? newHookName.trim(),
          secret: payload.webhook.secret,
        });
      }

      setNewHookName("");
      setNewHookUrl("");
      setFeedback({
        message:
          "Webhook cadastrado com sucesso. Copie o segredo HMAC agora — ele não será exibido novamente.",
        tone: "success",
      });
      await loadWebhooks();
    } finally {
      setIsCreatingHook(false);
    }
  }

  function openEditWebhook(hook: WebhookWithDeliveries) {
    setEditingHook(hook);
    setEditHookName(hook.name);
    setEditHookUrl(hook.url);
    setEditHookEvents(hook.events);
  }

  async function handleSaveEditWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingHook || isSavingHook || editHookEvents.length === 0) {
      return;
    }

    setIsSavingHook(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/integrations/webhooks/${encodeURIComponent(editingHook.id)}`,
        {
          body: JSON.stringify({
            events: editHookEvents,
            name: editHookName.trim(),
            url: editHookUrl.trim(),
          }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível atualizar o webhook.",
          tone: "error",
        });
        return;
      }

      setEditingHook(null);
      setFeedback({
        message: "Webhook atualizado com sucesso.",
        tone: "success",
      });
      await loadWebhooks();
    } finally {
      setIsSavingHook(false);
    }
  }

  async function handleToggleWebhook(hook: WebhookWithDeliveries) {
    setFeedback(null);
    const response = await fetch(
      `/api/integrations/webhooks/${encodeURIComponent(hook.id)}`,
      {
        body: JSON.stringify({ isActive: !hook.isActive }),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      },
    );

    if (response.ok) {
      await loadWebhooks();
    }
  }

  async function handleDeleteWebhook(id: string) {
    setFeedback(null);
    const response = await fetch(
      `/api/integrations/webhooks/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );

    if (response.ok) {
      setFeedback({
        message: "Webhook excluído com sucesso.",
        tone: "success",
      });
      await loadWebhooks();
    }
  }

  async function handleTestWebhook(id: string) {
    setTestingHookId(id);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/integrations/webhooks/${encodeURIComponent(id)}/test`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        delivery?: WorkspaceWebhookDeliveryRecord;
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível testar o webhook.",
          tone: "error",
        });
        return;
      }

      const ok = payload?.delivery?.success;
      const code = payload?.delivery?.statusCode;
      setFeedback({
        message: ok
          ? `Evento webhook.test entregue com sucesso (HTTP ${code ?? 200}).`
          : `Teste enviado, mas o endpoint respondeu com erro${code ? ` (HTTP ${code})` : ""}.`,
        tone: ok ? "success" : "error",
      });
      await loadWebhooks();
    } finally {
      setTestingHookId(null);
    }
  }

  return (
    <section
      className="panel space-y-6 p-6 sm:p-8"
      id="integracoes"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {mode === "api-keys" ? (
              <KeyRound className="size-5 text-(--accent)" />
            ) : mode === "webhooks" ? (
              <Webhook className="size-5 text-(--accent)" />
            ) : (
              <Plug className="size-5 text-(--accent)" />
            )}
            <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
              {mode === "api-keys"
                ? "Chaves de API"
                : mode === "webhooks"
                  ? "Webhooks"
                  : "Integrações (API e Webhooks)"}
            </h2>
            <span className="rounded-full bg-(--surface-subtle) px-2.5 py-0.5 text-xs font-bold text-(--secondary)">
              Departamento: {workspaceName}
            </span>
          </div>
          <p className="text-sm leading-6 text-(--secondary)">
            {mode === "api-keys"
              ? "Gerencie chaves de API isoladas (sk_live_…) para integrar ERPs, CRMs e automações com a API REST (/api/v1) deste departamento."
              : mode === "webhooks"
                ? "Cadastre endpoints HTTPS para receber notificações de eventos deste departamento assinadas com HMAC-SHA256."
                : "Integre ERPs, CRMs e automações (n8n, Make, Zapier) com a API REST pública (/api/v1) e receba notificações assinadas com HMAC-SHA256."}
          </p>
        </div>

        {mode === "all" ? (
          <div className="inline-flex rounded-xl border border-(--border) bg-(--surface-subtle) p-1">
            <button
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                activeTab === "api-keys"
                  ? "bg-(--surface) text-(--fg) shadow-xs"
                  : "text-(--secondary) hover:text-(--fg)"
              }`}
              onClick={() => setInternalTab("api-keys")}
              type="button"
            >
              <KeyRound className="size-3.5" />
              Chaves de API
            </button>
            <button
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                activeTab === "webhooks"
                  ? "bg-(--surface) text-(--fg) shadow-xs"
                  : "text-(--secondary) hover:text-(--fg)"
              }`}
              onClick={() => setInternalTab("webhooks")}
              type="button"
            >
              <Webhook className="size-3.5" />
              Webhooks
            </button>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <p
          className={
            feedback.tone === "error"
              ? "notice notice-danger text-sm"
              : "notice notice-success text-sm"
          }
          role="status"
        >
          {feedback.message}
        </p>
      ) : null}

      {activeTab === "api-keys" ? (
        <div className="space-y-5">
          <form
            className="grid gap-3 rounded-2xl border border-(--border) bg-(--surface-subtle) p-4 sm:grid-cols-[1fr_auto] sm:items-end"
            onSubmit={(event) => {
              void handleCreateKey(event);
            }}
          >
            <FieldShell
              disabled={isCreatingKey}
              label="Nova chave de API"
              maxLength={80}
              name="api-key-name"
              onChange={(event) => setNewKeyName(event.target.value)}
              placeholder="Ex.: Integração ERP / n8n Produção"
              readOnly={false}
              type="text"
              value={newKeyName}
            />
            <ShellButton
              disabled={isCreatingKey || !newKeyName.trim()}
              type="submit"
              variant="primary"
            >
              <Plus className="size-4" />
              {isCreatingKey ? "Gerando..." : "Gerar chave"}
            </ShellButton>
          </form>

          {isLoadingKeys ? (
            <p className="text-sm text-(--tertiary)">
              Carregando chaves de API...
            </p>
          ) : keys.length === 0 ? (
            <p className="text-sm text-(--tertiary)">
              Nenhuma chave de API cadastrada neste departamento.
            </p>
          ) : (
            <div className="divide-y divide-(--border) rounded-2xl border border-(--border) bg-(--surface)">
              {keys.map((item) => {
                const isLegacyGlobal = item.keyPrefix.startsWith("sdk_");
                const copyId = `prefix-${item.id}`;
                const isCopied = copiedId === copyId;

                return (
                  <div
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                    key={item.id}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-(--fg)">{item.name}</span>
                        <code className="rounded-md bg-(--surface-subtle) px-2 py-0.5 text-xs font-semibold text-(--secondary)">
                          {item.keyPrefix}••••••••
                        </code>
                        <button
                          className="inline-flex items-center gap-1 rounded-md border border-(--border) bg-(--paper) px-2 py-0.5 text-[0.7rem] font-semibold text-(--secondary) transition hover:text-(--fg)"
                          onClick={() => {
                            void copyText(item.keyPrefix, copyId);
                          }}
                          title="Copiar prefixo da chave"
                          type="button"
                        >
                          {isCopied ? (
                            <>
                              <Check className="size-3 text-emerald-600" />
                              Copiado!
                            </>
                          ) : (
                            <>
                              <Copy className="size-3" />
                              Copiar prefixo
                            </>
                          )}
                        </button>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${
                            isLegacyGlobal
                              ? "bg-amber-100 text-amber-800"
                              : "bg-(--accent-softer) text-(--accent-ink)"
                          }`}
                        >
                          {isLegacyGlobal ? "Global (legado)" : "Departamento"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${
                            item.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {item.isActive ? "Ativa" : "Revogada"}
                        </span>
                      </div>
                      <p className="text-xs text-(--tertiary)">
                        Último uso: {formatUnixPtBr(item.lastUsedAt)} · Criada em{" "}
                        {formatUnixPtBr(item.createdAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.isActive ? (
                        <ShellButton
                          className="h-8 px-3 text-xs"
                          onClick={() => {
                            void handleRevokeKey(item.id);
                          }}
                          type="button"
                          variant="secondary"
                        >
                          Revogar
                        </ShellButton>
                      ) : null}
                      <ShellButton
                        className="h-8 px-3 text-xs"
                        onClick={() => {
                          void handleDeleteKey(item.id);
                        }}
                        type="button"
                        variant="danger"
                      >
                        <Trash2 className="size-3.5" />
                        Excluir
                      </ShellButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form
            className="space-y-4 rounded-2xl border border-(--border) bg-(--surface-subtle) p-4"
            onSubmit={(event) => {
              void handleCreateWebhook(event);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <FieldShell
                disabled={isCreatingHook}
                label="Nome do webhook"
                maxLength={80}
                name="webhook-name"
                onChange={(event) => setNewHookName(event.target.value)}
                placeholder="Ex.: Middleware ERP"
                readOnly={false}
                type="text"
                value={newHookName}
              />
              <FieldShell
                disabled={isCreatingHook}
                label="URL de destino (HTTPS)"
                maxLength={2048}
                name="webhook-url"
                onChange={(event) => setNewHookUrl(event.target.value)}
                placeholder="https://api.suaempresa.com.br/webhooks/signudoc"
                readOnly={false}
                type="text"
                value={newHookUrl}
              />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-(--secondary)">
                Eventos inscritos
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {WEBHOOK_EVENT_OPTIONS.map((option) => (
                  <label
                    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-(--border) bg-(--surface) p-3 text-xs"
                    key={option.value}
                  >
                    <input
                      checked={newHookEvents.includes(option.value)}
                      className="mt-0.5 size-4 accent-(--accent)"
                      onChange={() =>
                        setNewHookEvents((prev) =>
                          toggleEvent(prev, option.value),
                        )
                      }
                      type="checkbox"
                    />
                    <span className="space-y-0.5">
                      <span className="block font-bold text-(--fg)">
                        {option.label}
                      </span>
                      <span className="block text-(--tertiary)">
                        {option.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <ShellButton
                disabled={
                  isCreatingHook ||
                  !newHookName.trim() ||
                  !newHookUrl.trim() ||
                  newHookEvents.length === 0
                }
                type="submit"
                variant="primary"
              >
                <Plus className="size-4" />
                {isCreatingHook ? "Cadastrando..." : "Cadastrar webhook"}
              </ShellButton>
            </div>
          </form>

          {revealedWebhookSecret ? (
            <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">
                  Segredo HMAC de &ldquo;{revealedWebhookSecret.name}&rdquo; (exibido apenas uma vez):
                </p>
                <button
                  className="text-[0.7rem] font-bold underline hover:opacity-80"
                  onClick={() => setRevealedWebhookSecret(null)}
                  type="button"
                >
                  Ocultar
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-white px-2.5 py-1 font-mono text-[0.78rem] text-slate-900">
                  {revealedWebhookSecret.secret}
                </code>
                <button
                  className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[0.72rem] font-bold text-amber-950 hover:bg-amber-100"
                  onClick={() => {
                    void copyText(
                      revealedWebhookSecret.secret,
                      "revealed-webhook-secret",
                    );
                  }}
                  type="button"
                >
                  {copiedId === "revealed-webhook-secret" ? (
                    <>
                      <Check className="size-3.5 text-emerald-600" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copiar segredo
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : null}

          {isLoadingWebhooks ? (
            <p className="text-sm text-(--tertiary)">Carregando webhooks...</p>
          ) : webhooks.length === 0 ? (
            <p className="text-sm text-(--tertiary)">
              Nenhum webhook cadastrado neste departamento.
            </p>
          ) : (
            <div className="space-y-4">
              {webhooks.map((hook) => (
                <div
                  className="space-y-4 rounded-2xl border border-(--border) bg-(--surface) p-4"
                  key={hook.id}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-(--fg)">
                          {hook.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${
                            hook.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {hook.isActive ? "Ativo" : "Inativo"}
                        </span>
                      </div>
                      <p className="break-all font-mono text-xs text-(--secondary)">
                        {hook.url}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {hook.events.map((ev) => (
                          <span
                            className="rounded-md bg-(--surface-subtle) px-2 py-0.5 font-mono text-[0.7rem] font-semibold text-(--secondary)"
                            key={ev}
                          >
                            {ev}
                          </span>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-(--tertiary)">
                        <span>Segredo HMAC:</span>
                        <code className="rounded bg-(--surface-subtle) px-2 py-0.5 font-mono text-[0.75rem] text-(--fg)">
                          {hook.secret}
                        </code>
                        <span className="text-[0.7rem] text-(--tertiary)">
                          (mascarado por segurança)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ShellButton
                        className="h-8 px-3 text-xs"
                        disabled={testingHookId === hook.id}
                        onClick={() => {
                          void handleTestWebhook(hook.id);
                        }}
                        type="button"
                        variant="secondary"
                      >
                        <Send className="size-3.5" />
                        {testingHookId === hook.id
                          ? "Testando..."
                          : "Testar Webhook"}
                      </ShellButton>
                      <ShellButton
                        className="h-8 px-3 text-xs"
                        onClick={() => {
                          void handleToggleWebhook(hook);
                        }}
                        type="button"
                        variant="secondary"
                      >
                        {hook.isActive ? "Desativar" : "Ativar"}
                      </ShellButton>
                      <ShellButton
                        className="h-8 px-3 text-xs"
                        onClick={() => openEditWebhook(hook)}
                        type="button"
                        variant="secondary"
                      >
                        <Pencil className="size-3.5" />
                        Editar
                      </ShellButton>
                      <ShellButton
                        className="h-8 px-3 text-xs"
                        onClick={() => {
                          void handleDeleteWebhook(hook.id);
                        }}
                        type="button"
                        variant="danger"
                      >
                        <Trash2 className="size-3.5" />
                        Excluir
                      </ShellButton>
                    </div>
                  </div>

                  {/* Recent deliveries */}
                  <div className="space-y-2 border-t border-(--border) pt-3">
                    <p className="text-xs font-bold text-(--secondary)">
                      Últimos disparos ({hook.deliveries.length})
                    </p>
                    {hook.deliveries.length === 0 ? (
                      <p className="text-xs text-(--tertiary)">
                        Nenhum disparo registrado ainda.
                      </p>
                    ) : (
                      <div className="max-h-44 space-y-1.5 overflow-y-auto">
                        {hook.deliveries.map((delivery) => (
                          <div
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-(--surface-subtle) px-3 py-2 text-xs"
                            key={delivery.id}
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2 py-0.5 font-mono text-[0.7rem] font-bold ${
                                  delivery.success
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-red-100 text-red-800"
                                }`}
                              >
                                {delivery.statusCode
                                  ? `HTTP ${delivery.statusCode}`
                                  : delivery.success
                                    ? "OK"
                                    : "Erro"}
                              </span>
                              <code className="font-semibold text-(--fg)">
                                {delivery.event}
                              </code>
                              {delivery.envelopeId ? (
                                <span className="text-(--tertiary)">
                                  Envelope: {delivery.envelopeId.slice(0, 8)}…
                                </span>
                              ) : null}
                            </div>
                            <span className="text-(--tertiary)">
                              {formatUnixPtBr(delivery.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* One-time API Key Display Modal */}
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setCreatedTokenModal(null);
          }
        }}
        open={Boolean(createdTokenModal)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chave de API gerada com sucesso</DialogTitle>
            <DialogDescription>
              Copie e guarde esta chave em local seguro agora. Por segurança, o
              token completo de <strong>{createdTokenModal?.name}</strong> não
              poderá ser exibido novamente.
            </DialogDescription>
          </DialogHeader>
          {createdTokenModal ? (
            <div className="space-y-3">
              <div className="break-all rounded-xl border border-(--border) bg-(--surface-subtle) p-3 font-mono text-xs text-(--fg)">
                {createdTokenModal.token}
              </div>
              <ShellButton
                className="w-full"
                onClick={() => {
                  void copyText(createdTokenModal.token, "new-api-key");
                }}
                type="button"
                variant="primary"
              >
                {copiedId === "new-api-key" ? (
                  <>
                    <Check className="size-4" />
                    Chave copiada!
                  </>
                ) : (
                  <>
                    <Copy className="size-4" />
                    Copiar chave de API
                  </>
                )}
              </ShellButton>
            </div>
          ) : null}
          <DialogFooter>
            <ShellButton
              onClick={() => setCreatedTokenModal(null)}
              type="button"
              variant="secondary"
            >
              Já copiei, fechar
            </ShellButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Webhook Dialog */}
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setEditingHook(null);
          }
        }}
        open={Boolean(editingHook)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar webhook</DialogTitle>
            <DialogDescription>
              Atualize o nome, URL de destino ou eventos inscritos deste
              webhook.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              void handleSaveEditWebhook(event);
            }}
          >
            <FieldShell
              disabled={isSavingHook}
              label="Nome do webhook"
              maxLength={80}
              name="edit-webhook-name"
              onChange={(event) => setEditHookName(event.target.value)}
              readOnly={false}
              type="text"
              value={editHookName}
            />
            <FieldShell
              disabled={isSavingHook}
              label="URL de destino"
              maxLength={2048}
              name="edit-webhook-url"
              onChange={(event) => setEditHookUrl(event.target.value)}
              readOnly={false}
              type="text"
              value={editHookUrl}
            />
            <div className="space-y-2">
              <p className="text-xs font-bold text-(--secondary)">Eventos</p>
              <div className="space-y-1.5">
                {WEBHOOK_EVENT_OPTIONS.map((option) => (
                  <label
                    className="flex cursor-pointer items-center gap-2 text-xs text-(--fg)"
                    key={option.value}
                  >
                    <input
                      checked={editHookEvents.includes(option.value)}
                      className="size-4 accent-(--accent)"
                      onChange={() =>
                        setEditHookEvents((prev) =>
                          toggleEvent(prev, option.value),
                        )
                      }
                      type="checkbox"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <DialogFooter>
              <ShellButton
                disabled={isSavingHook}
                onClick={() => setEditingHook(null)}
                type="button"
                variant="secondary"
              >
                Cancelar
              </ShellButton>
              <ShellButton
                disabled={
                  isSavingHook ||
                  !editHookName.trim() ||
                  !editHookUrl.trim() ||
                  editHookEvents.length === 0
                }
                type="submit"
                variant="primary"
              >
                {isSavingHook ? "Salvando..." : "Salvar alterações"}
              </ShellButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
