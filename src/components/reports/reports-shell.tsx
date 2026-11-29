"use client";

import {
  CalendarIcon,
  CheckCircle2Icon,
  ClockIcon,
  DownloadIcon,
  FileTextIcon,
  FolderIcon,
  TagIcon,
  XCircleIcon,
} from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";
import { StatusPanel } from "@/components/shared/status-panel";
import type { ReportsData, ReportVolumeBucket } from "@/lib/reports";

type ReportsShellProps = {
  initialData?: ReportsData;
  initialState?: "default" | "error";
};

function formatDateInputMask(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);

  if (digits.length <= 2) {
    return digits;
  }

  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }

  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function ReportsShell({
  initialData,
  initialState = "default",
}: ReportsShellProps) {
  const [data, setData] = useState<ReportsData | undefined>(initialData);
  const [fromDate, setFromDate] = useState(initialData?.dateRange.from ?? "");
  const [toDate, setToDate] = useState(initialData?.dateRange.to ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchReport(nextFrom: string, nextTo: string) {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (nextFrom.trim()) params.set("from", nextFrom.trim());
      if (nextTo.trim()) params.set("to", nextTo.trim());

      const query = params.toString();
      const response = await fetch(
        query ? `/api/reports?${query}` : "/api/reports",
      );
      const payload = (await response.json().catch(() => null)) as
        | (ReportsData & { error?: string })
        | null;

      if (!response.ok || !payload || !payload.summary) {
        setError(payload?.error ?? "Não foi possível carregar o relatório.");
        return;
      }

      setData(payload);
    } catch {
      setError("Não foi possível carregar o relatório.");
    } finally {
      setLoading(false);
    }
  }

  function handleFilterSubmit(event: FormEvent) {
    event.preventDefault();
    void fetchReport(fromDate, toDate);
  }

  function handleClearDates() {
    setFromDate("");
    setToDate("");
    void fetchReport("", "");
  }

  function buildCsvHref(): string {
    const params = new URLSearchParams({ format: "csv" });
    if (fromDate.trim()) params.set("from", fromDate.trim());
    if (toDate.trim()) params.set("to", toDate.trim());
    return `/api/reports?${params.toString()}`;
  }

  if (initialState === "error" || !data) {
    return (
      <div className="space-y-5">
        <PageHeader
          description="Acompanhe indicadores de volume e tempo médio de assinatura."
          title="Relatórios"
        />
        <StatusPanel
          action={{ href: "/reports", label: "Tentar novamente" }}
          description="Não foi possível carregar os dados de relatórios agora. Tente novamente."
          title="Erro ao carregar relatórios"
          tone="error"
        />
      </div>
    );
  }

  const maxFolderCount = Math.max(1, ...data.byFolder.map((item) => item.count));
  const maxTagCount = Math.max(1, ...data.byTag.map((item) => item.count));

  return (
    <div className="space-y-5">
      <PageHeader
        action={
          <ShellButton
            onClick={() => {
              // File download via API route, not a page navigation.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign(buildCsvHref());
            }}
          >
            <DownloadIcon aria-hidden="true" className="size-4" />
            Exportar CSV
          </ShellButton>
        }
        description={
          data.isAdminScope
            ? "Visão gerencial de todos os envelopes da organização."
            : "Visão gerencial dos seus envelopes."
        }
        title="Relatórios"
      />

      <section className="panel p-5" data-animate="enter" data-animate-delay="1">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={handleFilterSubmit}
        >
          <label className="grid gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-(--secondary)">
              <CalendarIcon aria-hidden="true" className="size-3.5" />
              Data inicial (DD/MM/AAAA)
            </span>
            <input
              aria-label="Data inicial"
              className="field-input w-44"
              inputMode="numeric"
              maxLength={10}
              onChange={(event) =>
                setFromDate(formatDateInputMask(event.target.value))
              }
              placeholder="01/01/2026"
              type="text"
              value={fromDate}
            />
          </label>

          <label className="grid gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-(--secondary)">
              <CalendarIcon aria-hidden="true" className="size-3.5" />
              Data final (DD/MM/AAAA)
            </span>
            <input
              aria-label="Data final"
              className="field-input w-44"
              inputMode="numeric"
              maxLength={10}
              onChange={(event) =>
                setToDate(formatDateInputMask(event.target.value))
              }
              placeholder="31/12/2026"
              type="text"
              value={toDate}
            />
          </label>

          <ShellButton loading={loading} type="submit">
            Filtrar período
          </ShellButton>

          {fromDate || toDate ? (
            <button
              className="btn-quiet"
              disabled={loading}
              onClick={handleClearDates}
              type="button"
            >
              Limpar período
            </button>
          ) : null}
        </form>

        {error ? (
          <div className="notice notice-danger mt-4 text-sm" role="alert">
            {error}
          </div>
        ) : null}
      </section>

      <section
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
        data-animate="enter"
        data-animate-delay="1"
      >
        <MetricCard
          icon={<FileTextIcon aria-hidden="true" className="size-4" />}
          label="Total de envelopes"
          tone="neutral"
          value={String(data.summary.total)}
        />
        <MetricCard
          icon={<CheckCircle2Icon aria-hidden="true" className="size-4" />}
          label="Concluídos"
          tone="success"
          value={String(data.summary.completed)}
        />
        <MetricCard
          icon={<ClockIcon aria-hidden="true" className="size-4" />}
          label="Pendentes"
          tone="accent"
          value={String(data.summary.pending)}
        />
        <MetricCard
          icon={<XCircleIcon aria-hidden="true" className="size-4" />}
          label="Recusados / Expirados"
          tone="danger"
          value={String(data.summary.declinedOrExpired)}
        />
        <MetricCard
          icon={<ClockIcon aria-hidden="true" className="size-4" />}
          label="Tempo médio de assinatura"
          tone="neutral"
          value={data.summary.averageSigningLabel}
        />
      </section>

      <section
        className="grid gap-5 lg:grid-cols-2"
        data-animate="enter"
        data-animate-delay="2"
      >
        <VolumeCard
          buckets={data.byFolder}
          emptyLabel="Nenhum envelope no período selecionado."
          icon={<FolderIcon aria-hidden="true" className="size-4" />}
          maxCount={maxFolderCount}
          title="Volume por Pasta"
        />
        <VolumeCard
          buckets={data.byTag}
          emptyLabel="Nenhum envelope no período selecionado."
          icon={<TagIcon aria-hidden="true" className="size-4" />}
          maxCount={maxTagCount}
          title="Volume por Etiqueta"
        />
      </section>

      <section className="panel p-5 sm:p-7" data-animate="enter" data-animate-delay="2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-(--fg)">
            Envelopes no período
          </h2>
          <span className="pill pill-neutral">
            {data.rows.length}{" "}
            {data.rows.length === 1 ? "envelope" : "envelopes"}
          </span>
        </div>

        {data.rows.length === 0 ? (
          <p className="mt-4 rounded-xl bg-(--surface) px-4 py-8 text-center text-sm text-(--secondary)">
            Nenhum envelope encontrado para o período selecionado.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-(--border) text-xs font-semibold text-(--secondary)">
                  <th className="py-2.5 pr-4">Título</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Pasta</th>
                  <th className="py-2.5 pr-4">Etiquetas</th>
                  <th className="py-2.5 pr-4">Criado em</th>
                  <th className="py-2.5">Concluído em</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--border)">
                {data.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pr-4 font-semibold text-(--fg)">
                      <Link
                        className="hover:underline"
                        href={`/envelopes/${row.id}`}
                      >
                        {row.title}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-(--secondary)">
                      {row.statusLabel}
                    </td>
                    <td className="py-3 pr-4 text-(--secondary)">
                      {row.folderName}
                    </td>
                    <td className="py-3 pr-4 text-(--secondary)">
                      {row.tagNames.length > 0 ? row.tagNames.join(", ") : "—"}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap text-(--secondary)">
                      {row.createdAtLabel}
                    </td>
                    <td className="py-3 whitespace-nowrap text-(--secondary)">
                      {row.completedAtLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function MetricCard({
  icon,
  label,
  tone,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  tone: "accent" | "danger" | "neutral" | "success";
  value: string;
}) {
  const toneClasses = {
    accent: "bg-(--accent-soft) text-(--accent)",
    danger: "bg-(--danger-soft) text-(--danger)",
    neutral: "bg-(--surface) text-(--secondary)",
    success: "bg-(--success-soft) text-(--success)",
  }[tone];

  return (
    <article className="panel flex flex-col justify-between gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-(--secondary)">
          {label}
        </span>
        <span
          className={`inline-flex size-8 items-center justify-center rounded-xl ${toneClasses}`}
        >
          {icon}
        </span>
      </div>
      <p className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
        {value}
      </p>
    </article>
  );
}

function VolumeCard({
  buckets,
  emptyLabel,
  icon,
  maxCount,
  title,
}: {
  buckets: readonly ReportVolumeBucket[];
  emptyLabel: string;
  icon: React.ReactNode;
  maxCount: number;
  title: string;
}) {
  return (
    <article className="panel p-5 sm:p-7">
      <div className="flex items-center gap-2 text-(--fg)">
        {icon}
        <h2 className="text-lg font-extrabold">{title}</h2>
      </div>

      {buckets.length === 0 ? (
        <p className="mt-4 rounded-xl bg-(--surface) px-4 py-6 text-center text-sm text-(--secondary)">
          {emptyLabel}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {buckets.map((bucket) => {
            const widthPercent = Math.max(
              6,
              Math.round((bucket.count / maxCount) * 100),
            );
            const barColor = bucket.color ?? "#94a3b8";

            return (
              <li className="space-y-1.5" key={bucket.id ?? bucket.name}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2 font-semibold text-(--fg)">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: barColor }}
                    />
                    <span className="truncate">{bucket.name}</span>
                  </span>
                  <span className="shrink-0 font-bold text-(--secondary)">
                    {bucket.count}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-(--surface)">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      backgroundColor: barColor,
                      width: `${widthPercent}%`,
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
