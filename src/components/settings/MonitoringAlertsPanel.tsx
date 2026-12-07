"use client";

import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { CompanyWithStats } from "@/lib/companies";
import { cn } from "@/lib/cn";
import type {
  CronJobHeartbeatRecord,
  OperationalAlertConfigRecord,
  OperationalAlertLogRecord,
} from "@/lib/operational-alerts";
import type { MonitoredWebhookDeliveryRecord } from "@/lib/webhooks";

type MonitoringTab = "alerts" | "cron" | "webhooks";

type MonitoringAlertsPanelProps = {
  companies: CompanyWithStats[];
  isGlobalAdmin: boolean;
};

function formatEpochPtBr(epoch: number | null | undefined): string {
  if (!epoch) return "Nunca executado";
  return new Date(epoch * 1000).toLocaleString("pt-BR", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}

function statusBadgeMeta(
  status: MonitoredWebhookDeliveryRecord["status"],
): { className: string; label: string } {
  switch (status) {
    case "delivered":
      return {
        className: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
        label: "Entregue",
      };
    case "retrying":
    case "pending":
    case "delivering":
      return {
        className: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
        label: "Em retentativa",
      };
    case "dead_letter":
    default:
      return {
        className: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
        label: "Falha definitiva",
      };
  }
}

const CRON_JOB_LABELS: Record<
  string,
  { description: string; title: string }
> = {
  dispatch_queue: {
    description: "Libera envelopes agendados na fila de disparo controlado.",
    title: "Fila de Disparo",
  },
  operational_checks: {
    description:
      "Verifica fila represada e lotes com alta taxa de falha/expiração.",
    title: "Verificações de Saúde",
  },
  reminders_expiration: {
    description:
      "Dispara lembretes automáticos e expira envelopes com prazo vencido.",
    title: "Lembretes e Expiração",
  },
  webhook_retries: {
    description:
      "Reenvia entregas de webhook com retentativa escalonada em caso de falha.",
    title: "Retentativa de Webhooks",
  },
};

export function MonitoringAlertsPanel({
  companies,
  isGlobalAdmin,
}: MonitoringAlertsPanelProps) {
  const [activeTab, setActiveTab] = useState<MonitoringTab>("webhooks");
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  // Webhooks tab state
  const [loadingWebhooks, setLoadingWebhooks] = useState(true);
  const [reprocessing, setReprocessing] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [companyFilter, setCompanyFilter] = useState("ALL");
  const [kpis, setKpis] = useState({
    deadLetterCount: 0,
    deliveriesLast24h: 0,
    queuedEnvelopesCount: 0,
    retryingCount: 0,
  });
  const [deliveries, setDeliveries] = useState<MonitoredWebhookDeliveryRecord[]>(
    [],
  );

  // Alerts + Cron state
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [alertScopeCompanyId, setAlertScopeCompanyId] = useState<string>(
    isGlobalAdmin ? "GLOBAL" : (companies[0]?.id ?? "GLOBAL"),
  );
  const [emailInput, setEmailInput] = useState("");
  const [alertConfig, setAlertConfig] = useState<OperationalAlertConfigRecord>({
    alertOnBatchHighFailure: true,
    alertOnEmailFailure: true,
    alertOnQueueBacklog: true,
    alertOnWebhookDeadLetter: true,
    alertWebhookUrl: null,
    companyId: null,
    cooldownMinutes: 30,
    id: null,
    queueBacklogMinutes: 30,
    recipientEmails: [],
    updatedAt: null,
  });
  const [alertLogs, setAlertLogs] = useState<OperationalAlertLogRecord[]>([]);
  const [heartbeats, setHeartbeats] = useState<CronJobHeartbeatRecord[]>([]);

  const showFeedback = (message: string, tone: "error" | "success") => {
    setFeedback({ message, tone });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const fetchWebhooks = useCallback(async () => {
    setLoadingWebhooks(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (companyFilter !== "ALL") params.set("companyId", companyFilter);
      const res = await fetch(`/api/monitoring/webhooks?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao carregar webhooks.");
      setKpis(data.kpis);
      setDeliveries(data.deliveries || []);
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao carregar webhooks.",
        "error",
      );
    } finally {
      setLoadingWebhooks(false);
    }
  }, [companyFilter, statusFilter]);

  const fetchAlertsAndCron = useCallback(async () => {
    setLoadingAlerts(true);
    try {
      const params = new URLSearchParams();
      if (alertScopeCompanyId && alertScopeCompanyId !== "GLOBAL") {
        params.set("companyId", alertScopeCompanyId);
      }
      const res = await fetch(`/api/monitoring/alerts?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao carregar alertas.");
      if (data.config) setAlertConfig(data.config);
      setAlertLogs(data.logs || []);
      setHeartbeats(data.heartbeats || []);
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao carregar alertas.",
        "error",
      );
    } finally {
      setLoadingAlerts(false);
    }
  }, [alertScopeCompanyId]);

  useEffect(() => {
    void fetchWebhooks();
  }, [fetchWebhooks]);

  useEffect(() => {
    void fetchAlertsAndCron();
  }, [fetchAlertsAndCron]);

  const handleResendSingle = async (deliveryId: string) => {
    setResendingId(deliveryId);
    try {
      const res = await fetch(`/api/monitoring/webhooks/${deliveryId}/resend`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao reenviar.");
      showFeedback(data.message || "Webhook reenviado.", "success");
      await fetchWebhooks();
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao reenviar webhook.",
        "error",
      );
    } finally {
      setResendingId(null);
    }
  };

  const handleReprocessAllFailed = async () => {
    setReprocessing(true);
    try {
      const res = await fetch("/api/monitoring/webhooks/reprocess-failed", {
        body: JSON.stringify({
          companyId: companyFilter === "ALL" ? null : companyFilter,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao reprocessar.");
      showFeedback(data.message || "Reprocessamento concluído.", "success");
      await fetchWebhooks();
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao reprocessar falhas.",
        "error",
      );
    } finally {
      setReprocessing(false);
    }
  };

  const handleAddEmailChip = () => {
    const clean = emailInput.trim().toLowerCase();
    if (!clean) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      showFeedback("Informe um endereço de e-mail válido.", "error");
      return;
    }
    if (!alertConfig.recipientEmails.includes(clean)) {
      setAlertConfig((prev) => ({
        ...prev,
        recipientEmails: [...prev.recipientEmails, clean],
      }));
    }
    setEmailInput("");
  };

  const handleSaveAlerts = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAlerts(true);
    try {
      const res = await fetch("/api/monitoring/alerts", {
        body: JSON.stringify({
          ...alertConfig,
          companyId:
            alertScopeCompanyId === "GLOBAL" ? null : alertScopeCompanyId,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao salvar alertas.");
      if (data.config) setAlertConfig(data.config);
      showFeedback(
        data.message || "Configurações de alertas salvas.",
        "success",
      );
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao salvar configurações.",
        "error",
      );
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleSendTestAlert = async () => {
    setTestingAlert(true);
    try {
      const res = await fetch("/api/monitoring/alerts/test", {
        body: JSON.stringify({
          companyId:
            alertScopeCompanyId === "GLOBAL" ? null : alertScopeCompanyId,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao enviar teste.");
      showFeedback(data.message || "Alerta de teste enviado.", "success");
      await fetchAlertsAndCron();
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao enviar alerta de teste.",
        "error",
      );
    } finally {
      setTestingAlert(false);
    }
  };

  const handleUpdateAlertStatus = async (
    id: string,
    status: "acknowledged" | "resolved",
  ) => {
    try {
      const res = await fetch(`/api/monitoring/alerts/${id}`, {
        body: JSON.stringify({ status }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao atualizar status.");
      showFeedback(data.message || "Status atualizado.", "success");
      await fetchAlertsAndCron();
    } catch (err) {
      showFeedback(
        err instanceof Error ? err.message : "Erro ao atualizar alerta.",
        "error",
      );
    }
  };

  const nowSeconds = Math.floor(Date.now() / 1000);
  const heartbeatMap = new Map(heartbeats.map((h) => [h.jobName, h]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-(--fg)">
            Monitoramento e Alertas
          </h2>
          <p className="mt-0.5 text-sm text-(--secondary)">
            Acompanhe entregas de webhooks, fila de retentativas, alertas
            operacionais e saúde das rotinas automáticas.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-(--border) bg-(--surface) p-1">
          {(
            [
              { icon: Activity, id: "webhooks", label: "Saúde e Webhooks" },
              { icon: BellRing, id: "alerts", label: "Alertas Operacionais" },
              { icon: Clock, id: "cron", label: "Rotina de Cron" },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  active
                    ? "bg-(--bg) text-(--fg) shadow-xs ring-1 ring-(--border)"
                    : "text-(--secondary) hover:text-(--fg)",
                )}
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                type="button"
              >
                <Icon className="size-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {feedback ? (
        <div
          className={cn(
            "rounded-xl border px-4 py-3 text-xs font-semibold",
            feedback.tone === "error"
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800",
          )}
          role="status"
        >
          {feedback.message}
        </div>
      ) : null}

      {/* ABA 1: SAÚDE E WEBHOOKS */}
      {activeTab === "webhooks" ? (
        <div className="space-y-5">
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-(--border) bg-(--bg) p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-(--secondary)">
                Entregas nas últimas 24h
              </p>
              <p className="mt-2 text-2xl font-bold text-(--fg)">
                {kpis.deliveriesLast24h}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                Em retentativa
              </p>
              <p className="mt-2 text-2xl font-bold text-amber-900">
                {kpis.retryingCount}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                Falhas definitivas
              </p>
              <p className="mt-2 text-2xl font-bold text-rose-800">
                {kpis.deadLetterCount}
              </p>
            </div>
            <div className="rounded-2xl border border-(--border) bg-(--bg) p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-(--secondary)">
                Envelopes na fila
              </p>
              <p className="mt-2 text-2xl font-bold text-indigo-700">
                {kpis.queuedEnvelopesCount}
              </p>
            </div>
          </div>

          {/* Filtros e Ações em lote */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--border) bg-(--bg) p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Filtrar por status"
                className="rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--fg)"
                onChange={(e) => setStatusFilter(e.target.value)}
                value={statusFilter}
              >
                <option value="ALL">Todos os status</option>
                <option value="delivered">Entregues</option>
                <option value="retrying">Em retentativa</option>
                <option value="dead_letter">Falha definitiva</option>
              </select>

              {companies.length > 0 ? (
                <select
                  aria-label="Filtrar por empresa"
                  className="rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--fg)"
                  onChange={(e) => setCompanyFilter(e.target.value)}
                  value={companyFilter}
                >
                  <option value="ALL">Todas as empresas</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                className="inline-flex items-center gap-1.5 rounded-xl border border-(--border) bg-(--bg) px-3 py-2 text-xs font-semibold text-(--fg) hover:bg-(--surface)"
                disabled={loadingWebhooks}
                onClick={() => void fetchWebhooks()}
                type="button"
              >
                <RefreshCw
                  className={cn("size-3.5", loadingWebhooks && "animate-spin")}
                />
                Atualizar
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                disabled={
                  reprocessing ||
                  (kpis.deadLetterCount === 0 && kpis.retryingCount === 0)
                }
                onClick={() => void handleReprocessAllFailed()}
                type="button"
              >
                <RotateCcw className="size-3.5" />
                {reprocessing
                  ? "Reprocessando..."
                  : "Reprocessar todos com falha"}
              </button>
            </div>
          </div>

          {/* Tabela de entregas */}
          <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--bg)">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-(--border) bg-(--surface) text-[11px] font-semibold uppercase tracking-wider text-(--secondary)">
                    <th className="px-4 py-3">Evento &amp; Webhook</th>
                    <th className="px-4 py-3">Empresa / Depto</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Tentativas</th>
                    <th className="px-4 py-3">HTTP</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--border)">
                  {deliveries.length === 0 ? (
                    <tr>
                      <td
                        className="px-4 py-10 text-center text-sm text-(--secondary)"
                        colSpan={6}
                      >
                        {loadingWebhooks
                          ? "Carregando entregas de webhooks..."
                          : "Nenhuma entrega de webhook encontrada para os filtros selecionados."}
                      </td>
                    </tr>
                  ) : (
                    deliveries.map((d) => {
                      const badge = statusBadgeMeta(d.status);
                      const isExpanded = expandedId === d.id;
                      return (
                        <tr className="hover:bg-(--surface)/50" key={d.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-(--fg)">
                              {d.webhookName || "Webhook"} &middot;{" "}
                              <span className="font-mono text-[11px]">
                                {d.eventType}
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-(--secondary)">
                              {formatEpochPtBr(d.createdAt)}
                              {d.nextAttemptAt
                                ? ` · Próxima tentativa: ${formatEpochPtBr(d.nextAttemptAt)}`
                                : ""}
                            </p>
                            {isExpanded ? (
                              <div className="mt-2 space-y-1 rounded-lg border border-(--border) bg-(--surface) p-2.5 text-[11px]">
                                <p>
                                  <strong>URL:</strong>{" "}
                                  <span className="font-mono break-all">
                                    {d.targetUrl}
                                  </span>
                                </p>
                                <p>
                                  <strong>Código da entrega:</strong>{" "}
                                  <span className="font-mono">{d.id}</span>
                                </p>
                                {d.lastErrorSummary ? (
                                  <p className="font-medium text-rose-700">
                                    <strong>Último erro:</strong>{" "}
                                    {d.lastErrorSummary}
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-(--fg)">
                              {d.companyName || "—"}
                            </p>
                            <p className="text-[11px] text-(--secondary)">
                              {d.workspaceName || "—"}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                                badge.className,
                              )}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-(--fg)">
                            {d.attempts}/{d.maxAttempts}
                          </td>
                          <td className="px-4 py-3 font-mono text-(--secondary)">
                            {d.lastHttpStatus ?? "—"}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                className="rounded-lg border border-(--border) bg-(--bg) px-2 py-1 text-[11px] font-semibold text-(--secondary) hover:text-(--fg)"
                                onClick={() =>
                                  setExpandedId(isExpanded ? null : d.id)
                                }
                                type="button"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="size-3.5" />
                                ) : (
                                  <ChevronDown className="size-3.5" />
                                )}
                              </button>
                              <button
                                className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                                disabled={resendingId === d.id}
                                onClick={() => void handleResendSingle(d.id)}
                                type="button"
                              >
                                {resendingId === d.id
                                  ? "Enviando..."
                                  : "Reenviar agora"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* ABA 2: ALERTAS OPERACIONAIS */}
      {activeTab === "alerts" ? (
        <div className="space-y-6">
          <form
            className="space-y-5 rounded-2xl border border-(--border) bg-(--bg) p-6"
            onSubmit={handleSaveAlerts}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-(--fg)">
                  Destinatários e Gatilhos de Alerta
                </h3>
                <p className="text-xs text-(--secondary)">
                  Defina quem deve ser avisado em caso de falhas operacionais
                  com trava anti-spam (cooldown).
                </p>
              </div>
              {companies.length > 0 ? (
                <select
                  aria-label="Escopo da configuração de alertas"
                  className="rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-xs font-semibold text-(--fg)"
                  onChange={(e) => setAlertScopeCompanyId(e.target.value)}
                  value={alertScopeCompanyId}
                >
                  {isGlobalAdmin ? (
                    <option value="GLOBAL">Configuração Global</option>
                  ) : null}
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      Empresa: {c.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {/* Chips de E-mail */}
            <div className="space-y-2">
              <label
                className="block text-xs font-semibold text-(--fg)"
                htmlFor="alert-email-input"
              >
                E-mails destinatários dos alertas
              </label>
              <div className="flex gap-2">
                <input
                  className="flex-1 rounded-xl border border-(--border) bg-(--surface) px-3.5 py-2 text-sm text-(--fg)"
                  id="alert-email-input"
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddEmailChip();
                    }
                  }}
                  placeholder="ti@suaempresa.com.br"
                  type="email"
                  value={emailInput}
                />
                <button
                  className="rounded-xl border border-(--border) bg-(--surface) px-4 py-2 text-xs font-semibold text-(--fg) hover:bg-(--border)/40"
                  onClick={handleAddEmailChip}
                  type="button"
                >
                  Adicionar
                </button>
              </div>
              {alertConfig.recipientEmails.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {alertConfig.recipientEmails.map((email) => (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700"
                      key={email}
                    >
                      {email}
                      <button
                        aria-label={`Remover ${email}`}
                        onClick={() =>
                          setAlertConfig((prev) => ({
                            ...prev,
                            recipientEmails: prev.recipientEmails.filter(
                              (e) => e !== email,
                            ),
                          }))
                        }
                        type="button"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-(--secondary)">
                  Nenhum e-mail adicionado ainda.
                </p>
              )}
            </div>

            {/* Webhook de Alerta (Slack / Teams / Discord / Genérico) */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  className="mb-1.5 block text-xs font-semibold text-(--fg)"
                  htmlFor="alert-webhook-url"
                >
                  Webhook de alerta (Slack, Teams, Discord ou JSON — opcional)
                </label>
                <input
                  className="w-full rounded-xl border border-(--border) bg-(--surface) px-3.5 py-2 text-sm text-(--fg)"
                  id="alert-webhook-url"
                  onChange={(e) =>
                    setAlertConfig((prev) => ({
                      ...prev,
                      alertWebhookUrl: e.target.value,
                    }))
                  }
                  placeholder="https://hooks.slack.com/services/..."
                  type="url"
                  value={alertConfig.alertWebhookUrl ?? ""}
                />
              </div>
              <div>
                <label
                  className="mb-1.5 block text-xs font-semibold text-(--fg)"
                  htmlFor="alert-cooldown"
                >
                  Intervalo anti-spam (Cooldown)
                </label>
                <select
                  className="w-full rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-sm text-(--fg)"
                  id="alert-cooldown"
                  onChange={(e) =>
                    setAlertConfig((prev) => ({
                      ...prev,
                      cooldownMinutes: Number(e.target.value) || 30,
                    }))
                  }
                  value={alertConfig.cooldownMinutes}
                >
                  <option value={15}>15 minutos</option>
                  <option value={30}>30 minutos (recomendado)</option>
                  <option value={60}>1 hora</option>
                  <option value={120}>2 horas</option>
                </select>
              </div>
            </div>

            {/* Switches individuais */}
            <div className="space-y-3 border-t border-(--border) pt-4">
              <p className="text-xs font-bold uppercase tracking-wider text-(--secondary)">
                Eventos monitorados
              </p>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-(--border) bg-(--surface)/50 px-4 py-3">
                <div>
                  <span className="block text-sm font-semibold text-(--fg)">
                    Webhook com falha definitiva após retentativas
                  </span>
                  <span className="block text-xs text-(--secondary)">
                    Avisa quando uma entrega esgota todas as 6 tentativas de
                    reenvio.
                  </span>
                </div>
                <input
                  checked={alertConfig.alertOnWebhookDeadLetter}
                  className="size-4 accent-indigo-600"
                  onChange={(e) =>
                    setAlertConfig((prev) => ({
                      ...prev,
                      alertOnWebhookDeadLetter: e.target.checked,
                    }))
                  }
                  type="checkbox"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-(--border) bg-(--surface)/50 px-4 py-3">
                <div>
                  <span className="block text-sm font-semibold text-(--fg)">
                    Falha no envio de e-mail (provedor SMTP/API)
                  </span>
                  <span className="block text-xs text-(--secondary)">
                    Notifica quando ocorrer falha crítica ao enviar convites ou
                    certificados.
                  </span>
                </div>
                <input
                  checked={alertConfig.alertOnEmailFailure}
                  className="size-4 accent-indigo-600"
                  onChange={(e) =>
                    setAlertConfig((prev) => ({
                      ...prev,
                      alertOnEmailFailure: e.target.checked,
                    }))
                  }
                  type="checkbox"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-(--border) bg-(--surface)/50 px-4 py-3">
                <label className="flex flex-1 cursor-pointer items-center justify-between gap-4">
                  <div>
                    <span className="block text-sm font-semibold text-(--fg)">
                      Fila de disparo represada
                    </span>
                    <span className="block text-xs text-(--secondary)">
                      Alerta se envelopes ficarem aguardando &ldquo;Na fila&rdquo; além
                      do limite configurado.
                    </span>
                  </div>
                  <input
                    checked={alertConfig.alertOnQueueBacklog}
                    className="size-4 accent-indigo-600"
                    onChange={(e) =>
                      setAlertConfig((prev) => ({
                        ...prev,
                        alertOnQueueBacklog: e.target.checked,
                      }))
                    }
                    type="checkbox"
                  />
                </label>
                {alertConfig.alertOnQueueBacklog ? (
                  <div className="flex items-center gap-2 text-xs text-(--secondary)">
                    <span>Limite:</span>
                    <input
                      aria-label="Minutos de fila represada"
                      className="w-20 rounded-lg border border-(--border) bg-(--bg) px-2 py-1 text-xs font-semibold text-(--fg)"
                      max={1440}
                      min={5}
                      onChange={(e) =>
                        setAlertConfig((prev) => ({
                          ...prev,
                          queueBacklogMinutes: Number(e.target.value) || 30,
                        }))
                      }
                      type="number"
                      value={alertConfig.queueBacklogMinutes}
                    />
                    <span>min</span>
                  </div>
                ) : null}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-(--border) bg-(--surface)/50 px-4 py-3">
                <div>
                  <span className="block text-sm font-semibold text-(--fg)">
                    Lote com alta taxa de falha ou expiração
                  </span>
                  <span className="block text-xs text-(--secondary)">
                    Dispara alerta quando 30% ou mais de um lote recente é
                    recusado ou cancelado.
                  </span>
                </div>
                <input
                  checked={alertConfig.alertOnBatchHighFailure}
                  className="size-4 accent-indigo-600"
                  onChange={(e) =>
                    setAlertConfig((prev) => ({
                      ...prev,
                      alertOnBatchHighFailure: e.target.checked,
                    }))
                  }
                  type="checkbox"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--border) pt-4">
              <button
                className="inline-flex items-center gap-1.5 rounded-xl border border-(--border) bg-(--surface) px-4 py-2 text-xs font-semibold text-(--fg) hover:bg-(--border)/40 disabled:opacity-60"
                disabled={testingAlert || loadingAlerts}
                onClick={() => void handleSendTestAlert()}
                type="button"
              >
                <Send className="size-3.5" />
                {testingAlert ? "Enviando teste..." : "Enviar alerta de teste"}
              </button>

              <button
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                disabled={savingAlerts}
                type="submit"
              >
                {savingAlerts ? "Salvando..." : "Salvar configurações"}
              </button>
            </div>
          </form>

          {/* Histórico de Alertas Emitidos */}
          <div className="rounded-2xl border border-(--border) bg-(--bg) p-5 space-y-3">
            <h3 className="text-sm font-bold text-(--fg)">
              Histórico recente de alertas
            </h3>
            {alertLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-(--secondary)">
                Nenhum alerta operacional registrado ainda.
              </p>
            ) : (
              <div className="divide-y divide-(--border)">
                {alertLogs.map((log) => (
                  <div
                    className="flex flex-wrap items-start justify-between gap-3 py-3"
                    key={log.id}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-(--fg)">
                          {log.title}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            log.status === "resolved"
                              ? "bg-emerald-50 text-emerald-700"
                              : log.status === "acknowledged"
                                ? "bg-indigo-50 text-indigo-700"
                                : "bg-amber-50 text-amber-800",
                          )}
                        >
                          {log.status === "resolved"
                            ? "Resolvido"
                            : log.status === "acknowledged"
                              ? "Reconhecido"
                              : "Aberto"}
                        </span>
                      </div>
                      <p className="text-xs text-(--secondary)">{log.message}</p>
                      <p className="text-[11px] text-(--secondary)">
                        {formatEpochPtBr(log.createdAt)}
                        {log.deliveredVia.length > 0
                          ? ` · Enviado via: ${log.deliveredVia.join(", ")}`
                          : ""}
                      </p>
                    </div>

                    {log.status !== "resolved" ? (
                      <div className="flex items-center gap-1.5">
                        {log.status === "open" ? (
                          <button
                            className="rounded-lg border border-(--border) px-2.5 py-1 text-[11px] font-semibold text-(--fg) hover:bg-(--surface)"
                            onClick={() =>
                              void handleUpdateAlertStatus(
                                log.id,
                                "acknowledged",
                              )
                            }
                            type="button"
                          >
                            Reconhecer
                          </button>
                        ) : null}
                        <button
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                          onClick={() =>
                            void handleUpdateAlertStatus(log.id, "resolved")
                          }
                          type="button"
                        >
                          Marcar resolvido
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* ABA 3: ROTINA DE CRON */}
      {activeTab === "cron" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {Object.entries(CRON_JOB_LABELS).map(([jobName, meta]) => {
              const hb = heartbeatMap.get(jobName);
              const ageSeconds = hb ? nowSeconds - hb.lastRunAt : null;
              const isHealthy =
                hb && hb.lastStatus === "ok" && ageSeconds !== null && ageSeconds <= 3600;
              const isError = hb && hb.lastStatus === "error";

              return (
                <div
                  className="rounded-2xl border border-(--border) bg-(--bg) p-5 space-y-2.5"
                  key={jobName}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-(--fg)">
                        {meta.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-(--secondary)">
                        {meta.description}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                        isError
                          ? "bg-rose-50 text-rose-700"
                          : isHealthy
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-800",
                      )}
                    >
                      {isError ? (
                        <AlertTriangle className="size-3" />
                      ) : isHealthy ? (
                        <CheckCircle2 className="size-3" />
                      ) : (
                        <Clock className="size-3" />
                      )}
                      {isError
                        ? "Com erro"
                        : isHealthy
                          ? "Saudável"
                          : "Sem execução recente"}
                    </span>
                  </div>

                  <p className="text-xs text-(--secondary)">
                    <strong>Última execução:</strong>{" "}
                    {formatEpochPtBr(hb?.lastRunAt)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
