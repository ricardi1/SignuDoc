"use client";

import { ArchiveIcon, BellRingIcon, LayersIcon, XIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import type { BatchSummaryItem } from "@/app/api/batches/route";

type BatchesResponse = {
  batches: BatchSummaryItem[];
  competencias: string[];
  tiposDocumento: string[];
};

export function BatchesArchiveBar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeBatchKey = searchParams.get("batchKey") ?? "";
  const activeTipo = searchParams.get("tipoDocumento") ?? "";
  const activeCompetencia = searchParams.get("competencia") ?? "";
  const activeStatus = searchParams.get("status") ?? "";
  const activeSearch = searchParams.get("q") ?? "";

  const [data, setData] = useState<BatchesResponse>({
    batches: [],
    competencias: [],
    tiposDocumento: [],
  });
  const [remindingKey, setRemindingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showBatches, setShowBatches] = useState(false);

  const loadBatches = useCallback(async () => {
    try {
      const res = await fetch("/api/batches", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as BatchesResponse;
      setData({
        batches: json.batches ?? [],
        competencias: json.competencias ?? [],
        tiposDocumento: json.tiposDocumento ?? [],
      });
    } catch {
      // Non-critical dashboard enhancement
    }
  }, []);

  useEffect(() => {
    void loadBatches();
    const handleContextChanged = () => {
      void loadBatches();
    };
    window.addEventListener("signudoc:context-changed", handleContextChanged);
    return () => {
      window.removeEventListener(
        "signudoc:context-changed",
        handleContextChanged,
      );
    };
  }, [loadBatches]);

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    next.delete("page");
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };

  const buildZipHref = (overrideBatchKey?: string) => {
    const params = new URLSearchParams();
    const effectiveBatch = overrideBatchKey ?? activeBatchKey;
    if (effectiveBatch) params.set("batchKey", effectiveBatch);
    if (!overrideBatchKey) {
      if (activeTipo) params.set("tipoDocumento", activeTipo);
      if (activeCompetencia) params.set("competencia", activeCompetencia);
      if (activeStatus) params.set("status", activeStatus);
      if (activeSearch) params.set("q", activeSearch);
    }
    const qs = params.toString();
    return qs ? `/api/envelopes/export-zip?${qs}` : "/api/envelopes/export-zip";
  };

  const handleRemindBatch = async (batchKey: string) => {
    setRemindingKey(batchKey);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/batches/${encodeURIComponent(batchKey)}/remind`,
        { method: "POST" },
      );
      const json = (await res.json()) as {
        cooldownMinutes?: number;
        error?: string;
        reminded?: number;
        skippedCooldown?: number;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Erro ao reenviar lembretes.");
      }
      setFeedback(
        `Lote "${batchKey}": ${json.reminded ?? 0} lembrete(s) enviado(s)${
          (json.skippedCooldown ?? 0) > 0
            ? `, ${json.skippedCooldown} aguardando intervalo mínimo (${json.cooldownMinutes ?? 60} min)`
            : ""
        }.`,
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "Erro ao reenviar lembretes.",
      );
    } finally {
      setRemindingKey(null);
    }
  };

  const hasFilters = Boolean(
    activeBatchKey || activeTipo || activeCompetencia,
  );

  return (
    <div className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            onClick={() => setShowBatches((prev) => !prev)}
            type="button"
          >
            <LayersIcon className="size-3.5 text-indigo-600" />
            Lotes ({data.batches.length})
          </button>

          {data.batches.length > 0 ? (
            <select
              aria-label="Filtrar por lote"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              onChange={(e) => updateParam("batchKey", e.target.value)}
              value={activeBatchKey}
            >
              <option value="">Lote: Todos</option>
              {data.batches.map((b) => (
                <option key={b.batchKey} value={b.batchKey}>
                  {b.batchLabel} ({b.signed}/{b.total})
                </option>
              ))}
            </select>
          ) : null}

          {data.tiposDocumento.length > 0 ? (
            <select
              aria-label="Filtrar por tipo de documento"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              onChange={(e) => updateParam("tipoDocumento", e.target.value)}
              value={activeTipo}
            >
              <option value="">Tipo: Todos</option>
              {data.tiposDocumento.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {tipo}
                </option>
              ))}
            </select>
          ) : null}

          {data.competencias.length > 0 ? (
            <select
              aria-label="Filtrar por competência"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              onChange={(e) => updateParam("competencia", e.target.value)}
              value={activeCompetencia}
            >
              <option value="">Competência: Todas</option>
              {data.competencias.map((comp) => (
                <option key={comp} value={comp}>
                  {comp}
                </option>
              ))}
            </select>
          ) : null}

          {hasFilters ? (
            <button
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              onClick={() => {
                const next = new URLSearchParams(searchParams.toString());
                next.delete("batchKey");
                next.delete("tipoDocumento");
                next.delete("competencia");
                next.delete("page");
                const qs = next.toString();
                router.push(qs ? `${pathname}?${qs}` : pathname);
              }}
              type="button"
            >
              <XIcon className="size-3.5" />
              Limpar metadados
            </button>
          ) : null}
        </div>

        <a
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          href={buildZipHref()}
        >
          <ArchiveIcon className="size-3.5" />
          Exportar ZIP
        </a>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800">
          {feedback}
        </div>
      ) : null}

      {showBatches && data.batches.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2">
          {data.batches.map((batch) => (
            <div
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
              key={batch.batchKey}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <button
                    className="text-left text-sm font-semibold text-slate-900 hover:text-indigo-700"
                    onClick={() => updateParam("batchKey", batch.batchKey)}
                    type="button"
                  >
                    {batch.batchLabel}
                  </button>
                  <p className="font-mono text-[11px] text-slate-500">
                    {batch.batchKey}
                  </p>
                </div>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                  {batch.progressPercent}%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${batch.progressPercent}%` }}
                />
              </div>

              <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                <span>Total: <strong>{batch.total}</strong></span>
                <span>Na fila: <strong>{batch.queued}</strong></span>
                <span>Enviados: <strong>{batch.sent}</strong></span>
                <span className="text-emerald-700">Assinados: <strong>{batch.signed}</strong></span>
                <span className="text-amber-700">Expirados: <strong>{batch.expired}</strong></span>
                <span className="text-rose-700">Falhas: <strong>{batch.failed}</strong></span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  disabled={remindingKey === batch.batchKey || batch.sent === 0}
                  onClick={() => void handleRemindBatch(batch.batchKey)}
                  type="button"
                >
                  <BellRingIcon className="size-3.5" />
                  {remindingKey === batch.batchKey
                    ? "Reenviando..."
                    : "Reenviar lembrete para pendentes"}
                </button>
                <a
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                  href={buildZipHref(batch.batchKey)}
                >
                  <ArchiveIcon className="size-3.5" />
                  ZIP do lote
                </a>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
