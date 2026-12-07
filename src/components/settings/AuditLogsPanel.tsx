"use client";

import { Download, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { AdminAuditLogRecord } from "@/lib/admin-audit";
import type { CompanyWithStats } from "@/lib/companies";
import { cn } from "@/lib/cn";

type AuditLogsPanelProps = {
  companies: CompanyWithStats[];
};

const CATEGORY_META: Record<
  string,
  { badgeClass: string; label: string }
> = {
  companies: {
    badgeClass: "bg-indigo-50 text-indigo-700",
    label: "Empresas e Chaves",
  },
  documents: {
    badgeClass: "bg-amber-50 text-amber-800",
    label: "Acesso a Documentos",
  },
  envelopes: {
    badgeClass: "bg-sky-50 text-sky-700",
    label: "Envelopes e Lotes",
  },
  security: {
    badgeClass: "bg-rose-50 text-rose-700",
    label: "Segurança",
  },
  users: {
    badgeClass: "bg-emerald-50 text-emerald-700",
    label: "Usuários e Permissões",
  },
};

function formatActorRolePtBr(role: string): string {
  switch (role) {
    case "admin_global":
    case "admin":
      return "Administrador Geral";
    case "company_admin":
      return "Administrador de Empresa";
    case "workspace_admin":
    case "owner":
      return "Gestor de Departamento";
    case "member":
    case "user":
      return "Operador";
    case "system":
      return "Sistema";
    case "anonymous":
      return "Visitante";
    default:
      return role;
  }
}

function formatDateTimePtBr(epoch: number): string {
  if (!epoch) return "—";
  return new Date(epoch * 1000).toLocaleString("pt-BR", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    year: "2-digit",
  });
}

function periodToFromEpoch(period: string): number | null {
  const now = Math.floor(Date.now() / 1000);
  if (period === "24h") return now - 24 * 3600;
  if (period === "7d") return now - 7 * 24 * 3600;
  if (period === "30d") return now - 30 * 24 * 3600;
  return null;
}

export function AuditLogsPanel({ companies }: AuditLogsPanelProps) {
  const [period, setPeriod] = useState("7d");
  const [companyId, setCompanyId] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<AdminAuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);

  const buildQueryParams = useCallback(() => {
    const params = new URLSearchParams();
    const from = periodToFromEpoch(period);
    if (from) params.set("from", String(from));
    if (companyId !== "ALL") params.set("companyId", companyId);
    if (category !== "ALL") params.set("category", category);
    if (search.trim()) params.set("search", search.trim());
    params.set("limit", "100");
    return params;
  }, [category, companyId, period, search]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = buildQueryParams();
      const res = await fetch(`/api/audit-logs?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao carregar trilha de auditoria.");
      }
      setItems(data.items || []);
      setTotal(Number(data.total) || 0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar os registros.",
      );
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchLogs();
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  const handleExportCsv = () => {
    const params = buildQueryParams();
    window.location.href = `/api/audit-logs/export?${params.toString()}`;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-indigo-600" />
            <h2 className="text-xl font-bold tracking-tight text-(--fg)">
              Auditoria Administrativa (LGPD)
            </h2>
          </div>
          <p className="mt-0.5 text-sm text-(--secondary)">
            Registro imutável de acessos a documentos sensíveis, alterações de
            permissões, governança e operações críticas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            className="inline-flex items-center gap-1.5 rounded-xl border border-(--border) bg-(--bg) px-3 py-2 text-xs font-semibold text-(--fg) hover:bg-(--surface)"
            disabled={loading}
            onClick={() => void fetchLogs()}
            type="button"
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Atualizar
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            onClick={handleExportCsv}
            type="button"
          >
            <Download className="size-3.5" />
            Exportar CSV de Auditoria
          </button>
        </div>
      </div>

      {/* Filtros rápidos */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-(--border) bg-(--bg) p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-(--secondary)" />
          <input
            aria-label="Buscar por usuário ou recurso"
            className="w-full rounded-xl border border-(--border) bg-(--surface) py-2 pl-9 pr-3 text-xs text-(--fg)"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar usuário, documento ou ação..."
            type="text"
            value={search}
          />
        </div>

        <select
          aria-label="Filtrar por período"
          className="rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--fg)"
          onChange={(e) => setPeriod(e.target.value)}
          value={period}
        >
          <option value="24h">Últimas 24 horas</option>
          <option value="7d">Últimos 7 dias</option>
          <option value="30d">Últimos 30 dias</option>
          <option value="ALL">Todo o período</option>
        </select>

        <select
          aria-label="Filtrar por categoria"
          className="rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--fg)"
          onChange={(e) => setCategory(e.target.value)}
          value={category}
        >
          <option value="ALL">Todas as categorias</option>
          <option value="documents">Acesso a Documentos</option>
          <option value="users">Usuários e Permissões</option>
          <option value="companies">Empresas e Chaves</option>
          <option value="envelopes">Envelopes e Lotes</option>
          <option value="security">Segurança / Login</option>
        </select>

        <select
          aria-label="Filtrar por empresa"
          className="rounded-xl border border-(--border) bg-(--surface) px-3 py-2 text-xs font-medium text-(--fg)"
          onChange={(e) => setCompanyId(e.target.value)}
          value={companyId}
        >
          <option value="ALL">Todas as empresas</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      ) : null}

      {/* Tabela de Auditoria */}
      <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--bg)">
        <div className="flex items-center justify-between border-b border-(--border) bg-(--surface)/60 px-4 py-2.5 text-xs text-(--secondary)">
          <span>
            Exibindo <strong>{items.length}</strong> de{" "}
            <strong>{total}</strong> evento(s)
          </span>
          <span>Registros imutáveis (somente leitura)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-(--border) bg-(--surface) text-[11px] font-semibold uppercase tracking-wider text-(--secondary)">
                <th className="px-4 py-3">Data / Hora</th>
                <th className="px-4 py-3">Evento</th>
                <th className="px-4 py-3">Autor</th>
                <th className="px-4 py-3">Empresa / Depto</th>
                <th className="px-4 py-3 text-right">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-(--border)">
              {items.length === 0 ? (
                <tr>
                  <td
                    className="px-4 py-10 text-center text-sm text-(--secondary)"
                    colSpan={5}
                  >
                    {loading
                      ? "Carregando trilha de auditoria..."
                      : "Nenhum evento registrado para os filtros selecionados."}
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const cat = CATEGORY_META[item.category] ?? {
                    badgeClass: "bg-slate-100 text-slate-700",
                    label: item.category,
                  };
                  return (
                    <tr className="hover:bg-(--surface)/50" key={item.id}>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-(--secondary)">
                        {formatDateTimePtBr(item.occurredAt)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-(--fg)">
                          {item.description}
                        </p>
                        <span
                          className={cn(
                            "mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            cat.badgeClass,
                          )}
                        >
                          {cat.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-(--fg)">
                          {item.actorName}
                        </p>
                        <p className="text-[11px] text-(--secondary)">
                          {formatActorRolePtBr(item.actorRole)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-(--fg)">
                          {item.companyName || "Global"}
                        </p>
                        <p className="text-[11px] text-(--secondary)">
                          {item.workspaceName || "—"}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-[11px] text-(--secondary)">
                        {item.ipAddress || "—"}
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
  );
}
