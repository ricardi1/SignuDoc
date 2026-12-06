"use client";

import {
  AlertCircleIcon,
  BanIcon,
  BellIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileSpreadsheetIcon,
  FolderIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  PenToolIcon,
  PlusIcon,
  SearchIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  DashboardDocumentsHeader,
  type DashboardPagination,
  type DashboardShellState,
  type DashboardView,
} from "@/components/dashboard/dashboard-documents-surface";
import { EnvelopeDetailDrawer } from "@/components/dashboard/EnvelopeDetailDrawer";
import {
  EnvelopeOrganizationBadges,
} from "@/components/organization/envelope-organization-picker";
import { ManageOrganizationDialog } from "@/components/organization/manage-organization-dialog";
import { DocumentThumbnail } from "@/components/shared/document-thumbnail";
import { ShellButton } from "@/components/shared/form-shell";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/cn";
import {
  buildEnvelopesCsv,
  formatEnvelopeStatusPtBr,
  formatRelativeTimePtBr,
  formatShortDatePtBr,
  isEnvelopeOverdue,
  OVERDUE_DAYS,
  type DashboardStatusChip,
  type DashboardStatusCounts,
} from "@/lib/dashboard-envelopes";
import type { DashboardEnvelopeListItem } from "@/lib/envelopes";
import type { FolderRecord, TagRecord } from "@/lib/folders-tags";
import { getInitials } from "@/lib/initials";
import type { WorkspacePermission } from "@/lib/permissions";
import { formatSignerRoleLabel } from "@/lib/signing-format";

type DashboardShellProps = {
  canEdit?: boolean;
  canInPerson?: boolean;
  effectivePermissions?: WorkspacePermission[];
  envelopes?: readonly DashboardEnvelopeListItem[];
  initialCounts?: DashboardStatusCounts;
  initialFolders?: readonly FolderRecord[];
  initialSearch?: string;
  initialState?: DashboardShellState;
  initialStatus?: DashboardStatusChip;
  initialTags?: readonly TagRecord[];
  isSuperAdmin?: boolean;
  pagination?: DashboardPagination;
  view?: DashboardView;
  views?: readonly DashboardView[];
};

const STATUS_CHIPS: ReadonlyArray<{
  id: DashboardStatusChip;
  label: string;
}> = [
  { id: "all", label: "Todos" },
  { id: "pending", label: "Aguardando assinatura" },
  { id: "completed", label: "Concluídos" },
  { id: "expired_or_voided", label: "Expirados / Cancelados" },
  { id: "overdue", label: "Atrasados" },
];

function statusBadgeStyle(envelope: DashboardEnvelopeListItem): string {
  if (envelope.status === "sent" && envelope.expired) {
    return "bg-rose-100 text-rose-800";
  }
  switch (envelope.status) {
    case "completed":
      return "bg-emerald-100 text-emerald-800";
    case "sent":
      return "bg-amber-100 text-amber-800";
    case "declined":
      return "bg-rose-100 text-rose-800";
    case "voided":
      return "bg-slate-200 text-slate-700";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function DashboardShell({
  canEdit = true,
  canInPerson = true,
  effectivePermissions,
  envelopes: initialEnvelopes = [],
  initialCounts = {
    all: 0,
    completed: 0,
    expired_or_voided: 0,
    overdue: 0,
    pending: 0,
  },
  initialFolders = [],
  initialSearch = "",
  initialState = "default",
  initialStatus = "all",
  initialTags = [],
  isSuperAdmin = false,
  pagination,
  view,
  views,
}: DashboardShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const resolvedCanEdit =
    isSuperAdmin ||
    (effectivePermissions
      ? effectivePermissions.includes("envelopes.create")
      : canEdit);
  const resolvedCanInPerson =
    isSuperAdmin ||
    (effectivePermissions
      ? effectivePermissions.includes("envelopes.remind") ||
        effectivePermissions.includes("envelopes.create")
      : canInPerson);

  const [envelopes, setEnvelopes] = useState<DashboardEnvelopeListItem[]>([
    ...initialEnvelopes,
  ]);
  const [counts, setCounts] = useState<DashboardStatusCounts>(initialCounts);
  const [statusChip, setStatusChip] =
    useState<DashboardStatusChip>(initialStatus);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [isLoadingList, setIsLoadingList] = useState(false);

  const [folders, setFolders] = useState<FolderRecord[]>([...initialFolders]);
  const [tags, setTags] = useState<TagRecord[]>([...initialTags]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [selectedTagId, setSelectedTagId] = useState<string>("");
  const [manageOpen, setManageOpen] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [drawerEnvelopeId, setDrawerEnvelopeId] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Per-row quick action states
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyingKey, setCopyingKey] = useState<string | null>(null);
  const [openCopyPopoverId, setOpenCopyPopoverId] = useState<string | null>(
    null,
  );
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [isBulkReminding, setIsBulkReminding] = useState(false);
  const [voidTarget, setVoidTarget] =
    useState<DashboardEnvelopeListItem | null>(null);
  const [isVoiding, setIsVoiding] = useState(false);

  const showToast = useCallback(
    (tone: "error" | "success", message: string) => {
      setToast({ message, tone });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 4500);
    },
    [],
  );

  // Sync server-provided props when route/workspace refreshes
  useEffect(() => {
    setEnvelopes([...initialEnvelopes]);
  }, [initialEnvelopes]);

  useEffect(() => {
    setCounts(initialCounts);
  }, [initialCounts]);

  const fetchEnvelopes = useCallback(
    async (nextStatus: DashboardStatusChip, nextQuery: string) => {
      setIsLoadingList(true);
      try {
        const params = new URLSearchParams();
        if (view && view !== "mine") {
          params.set("view", view);
        }
        if (nextStatus !== "all") {
          params.set("status", nextStatus);
        }
        if (nextQuery.trim()) {
          params.set("q", nextQuery.trim());
        }

        const response = await fetch(`/api/envelopes?${params.toString()}`, {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => null)) as {
          counts?: DashboardStatusCounts;
          envelopes?: DashboardEnvelopeListItem[];
          error?: string;
        } | null;

        if (!response.ok || !payload) {
          showToast(
            "error",
            payload?.error ?? "Não foi possível atualizar a listagem.",
          );
          return;
        }

        setEnvelopes(payload.envelopes ?? []);
        if (payload.counts) {
          setCounts(payload.counts);
        }
        setSelectedIds(new Set());
      } catch {
        showToast("error", "Erro de comunicação ao atualizar os envelopes.");
      } finally {
        setIsLoadingList(false);
      }
    },
    [showToast, view],
  );

  const syncUrlAndFetch = useCallback(
    (nextStatus: DashboardStatusChip, nextQuery: string) => {
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("page");
      if (nextStatus !== "all") {
        nextParams.set("status", nextStatus);
      } else {
        nextParams.delete("status");
      }
      if (nextQuery.trim()) {
        nextParams.set("q", nextQuery.trim());
      } else {
        nextParams.delete("q");
      }

      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      void fetchEnvelopes(nextStatus, nextQuery);
    },
    [fetchEnvelopes, pathname, router, searchParams],
  );

  // Debounced unified search (300ms)
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }

    const timer = window.setTimeout(() => {
      syncUrlAndFetch(statusChip, searchInput);
    }, 300);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // Close copy-link popover on click outside
  useEffect(() => {
    if (!openCopyPopoverId) {
      return;
    }
    const handleClickOutside = () => setOpenCopyPopoverId(null);
    window.addEventListener("click", handleClickOutside);
    return () => window.removeEventListener("click", handleClickOutside);
  }, [openCopyPopoverId]);

  const visibleEnvelopes = useMemo(() => {
    return envelopes.filter((envelope) => {
      const matchesFolder =
        selectedFolderId === ""
          ? true
          : selectedFolderId === "__none__"
            ? !envelope.folder
            : envelope.folder?.id === selectedFolderId;
      const matchesTag =
        selectedTagId === ""
          ? true
          : selectedTagId === "__none__"
            ? (envelope.tags?.length ?? 0) === 0
            : (envelope.tags?.some((t) => t.id === selectedTagId) ?? false);

      return matchesFolder && matchesTag;
    });
  }, [envelopes, selectedFolderId, selectedTagId]);

  const allVisibleSelected =
    visibleEnvelopes.length > 0 &&
    visibleEnvelopes.every((env) => selectedIds.has(env.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleEnvelopes.map((env) => env.id)));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleEditSentAsDraft(envelopeId: string) {
    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/copy`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        id?: string;
      } | null;

      if (!response.ok || !payload?.id) {
        showToast(
          "error",
          payload?.error ??
            "Não foi possível abrir uma cópia editável deste envelope.",
        );
        return;
      }

      router.push(`/envelopes/${encodeURIComponent(payload.id)}/prepare`);
    } catch {
      showToast("error", "Erro ao preparar edição do envelope.");
    }
  }

  async function handleStartInPerson(envelopeId: string, signerId: string) {
    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/signers/${encodeURIComponent(signerId)}/in-person`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        redirectUrl?: string;
      } | null;

      if (!response.ok || !payload?.redirectUrl) {
        showToast(
          "error",
          payload?.error ??
            "Não foi possível iniciar a assinatura presencial.",
        );
        return;
      }

      window.location.assign(payload.redirectUrl);
    } catch {
      showToast(
        "error",
        "Não foi possível iniciar a assinatura presencial.",
      );
    }
  }

  async function handleCopySignerLink(envelopeId: string, signerId: string) {
    const key = `${envelopeId}:${signerId}`;
    if (copyingKey) {
      return;
    }
    setCopyingKey(key);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/signers/${encodeURIComponent(signerId)}/link`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        signingUrl?: string;
      } | null;

      if (!response.ok || !payload?.signingUrl) {
        showToast("error", payload?.error ?? "Não foi possível gerar o link.");
        return;
      }

      await navigator.clipboard.writeText(payload.signingUrl);
      setCopiedKey(key);
      showToast("success", "Link de assinatura copiado!");
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch {
      showToast("error", "Não foi possível copiar para a área de transferência.");
    } finally {
      setCopyingKey(null);
    }
  }

  async function handleRemindSingle(envelopeId: string) {
    if (remindingId) {
      return;
    }
    setRemindingId(envelopeId);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(envelopeId)}/nudge`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        nextAvailableAtLabel?: string;
      } | null;

      if (!response.ok) {
        showToast(
          "error",
          payload?.error ??
            (payload?.nextAvailableAtLabel
              ? `Lembrete recente já enviado. Próximo disponível em ${payload.nextAvailableAtLabel}.`
              : "Não foi possível enviar o lembrete agora."),
        );
        return;
      }

      showToast("success", "Lembrete enviado aos signatários pendentes.");
      void fetchEnvelopes(statusChip, searchInput);
    } catch {
      showToast("error", "Erro de comunicação ao reenviar lembrete.");
    } finally {
      setRemindingId(null);
    }
  }

  async function handleBulkRemind() {
    if (isBulkReminding) {
      return;
    }
    const pendingSelected = visibleEnvelopes.filter(
      (env) => selectedIds.has(env.id) && env.status === "sent" && !env.expired,
    );

    if (pendingSelected.length === 0) {
      showToast(
        "error",
        "Nenhum envelope pendente selecionado para enviar lembrete.",
      );
      return;
    }

    setIsBulkReminding(true);
    let sent = 0;
    let skipped = 0;

    try {
      for (const env of pendingSelected) {
        const res = await fetch(
          `/api/envelopes/${encodeURIComponent(env.id)}/nudge`,
          { method: "POST" },
        );
        if (res.ok) {
          sent += 1;
        } else {
          skipped += 1;
        }
      }

      if (sent > 0) {
        showToast(
          "success",
          `${sent} lembrete(s) enviado(s)${skipped > 0 ? ` · ${skipped} em cooldown ou ignorado(s)` : ""}.`,
        );
        void fetchEnvelopes(statusChip, searchInput);
      } else {
        showToast(
          "error",
          "Os envelopes selecionados já receberam lembrete recentemente (cooldown ativo).",
        );
      }
    } finally {
      setIsBulkReminding(false);
    }
  }

  function handleExportCsv() {
    const selectedEnvelopes = visibleEnvelopes.filter((env) =>
      selectedIds.has(env.id),
    );
    if (selectedEnvelopes.length === 0) {
      return;
    }

    const csv = buildEnvelopesCsv(selectedEnvelopes);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `envelopes-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(
      "success",
      `CSV exportado com ${selectedEnvelopes.length} envelope(s).`,
    );
  }

  async function handleConfirmVoid() {
    if (!voidTarget || isVoiding) {
      return;
    }
    setIsVoiding(true);

    try {
      const response = await fetch(
        `/api/envelopes/${encodeURIComponent(voidTarget.id)}/void`,
        {
          body: JSON.stringify({ reason: "Cancelado pelo operador no painel." }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        showToast(
          "error",
          payload?.error ?? "Não foi possível cancelar o envelope.",
        );
        return;
      }

      showToast("success", `Envelope "${voidTarget.title}" cancelado.`);
      setVoidTarget(null);
      void fetchEnvelopes(statusChip, searchInput);
    } catch {
      showToast("error", "Erro de comunicação ao cancelar o envelope.");
    } finally {
      setIsVoiding(false);
    }
  }

  const pendingSelectedCount = visibleEnvelopes.filter(
    (env) => selectedIds.has(env.id) && env.status === "sent" && !env.expired,
  ).length;

  return (
    <div className="space-y-5">
      <DashboardDocumentsHeader view={view} views={views} />

      {toast ? (
        <div
          className={`notice flex items-center justify-between gap-3 text-sm ${
            toast.tone === "success" ? "notice-success" : "notice-danger"
          }`}
          role="status"
        >
          <span>{toast.message}</span>
          <button
            aria-label="Fechar aviso"
            className="text-current opacity-70 hover:opacity-100"
            onClick={() => setToast(null)}
            type="button"
          >
            <XIcon className="size-4" />
          </button>
        </div>
      ) : null}

      {initialState === "empty" ? (
        view === "all" ? (
          <EmptyInstallState />
        ) : (
          <EmptyDashboardState />
        )
      ) : initialState === "error" ? (
        <section className="panel p-8 text-center">
          <AlertCircleIcon className="mx-auto size-8 text-rose-600" />
          <h2 className="mt-3 text-lg font-extrabold text-(--fg)">
            Não foi possível carregar os documentos
          </h2>
          <p className="mt-1 text-sm text-(--secondary)">
            Recarregue a página para tentar novamente.
          </p>
          <div className="mt-4">
            <ShellButton onClick={() => window.location.reload()}>
              Tentar novamente
            </ShellButton>
          </div>
        </section>
      ) : (
        <section className="panel overflow-visible rounded-2xl">
          {/* Barra Superior: Chips de Filtro + Busca Unificada */}
          <div className="space-y-3 border-b border-(--border) p-4 sm:p-5">
            {/* Chips de status sincronizados na URL */}
            <div
              aria-label="Filtrar envelopes por status"
              className="flex flex-wrap items-center gap-2"
              role="tablist"
            >
              {STATUS_CHIPS.map((chip) => {
                const isActive = statusChip === chip.id;
                const count = counts[chip.id] ?? 0;
                const isOverdueChip = chip.id === "overdue";

                return (
                  <button
                    aria-selected={isActive}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition",
                      isActive
                        ? isOverdueChip
                          ? "border-amber-400 bg-amber-50 text-amber-900 shadow-xs"
                          : "border-(--accent) bg-(--accent-softer) text-(--accent-ink) shadow-xs"
                        : "border-(--border) bg-white text-(--secondary) hover:border-(--border-strong) hover:text-(--fg)",
                    )}
                    key={chip.id}
                    onClick={() => {
                      setStatusChip(chip.id);
                      syncUrlAndFetch(chip.id, searchInput);
                    }}
                    role="tab"
                    type="button"
                  >
                    <span>{chip.label}</span>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[0.6875rem] tabular-nums",
                        isActive
                          ? isOverdueChip
                            ? "bg-amber-200/80 text-amber-900"
                            : "bg-(--accent)/15 text-(--accent-ink)"
                          : "bg-(--surface-subtle) text-(--tertiary)",
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Busca unificada + filtros de pasta/tag */}
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 lg:max-w-md">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-(--tertiary)"
                />
                <input
                  aria-label="Buscar envelopes"
                  className="field-input h-10 w-full pl-10 pr-9 text-sm"
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Buscar por título, signatário, CPF ou RA..."
                  type="text"
                  value={searchInput}
                />
                {searchInput ? (
                  <button
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-(--tertiary) transition hover:bg-(--surface) hover:text-(--fg)"
                    onClick={() => setSearchInput("")}
                    type="button"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {folders.length > 0 ? (
                  <div className="relative inline-flex items-center">
                    <FolderIcon
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2.5 size-3.5 text-(--tertiary)"
                    />
                    <select
                      aria-label="Filtrar por pasta"
                      className="field-input h-9 pl-8 pr-7 text-xs font-semibold"
                      onChange={(e) => setSelectedFolderId(e.target.value)}
                      value={selectedFolderId}
                    >
                      <option value="">Todas as pastas</option>
                      <option value="__none__">Sem pasta</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {tags.length > 0 ? (
                  <div className="relative inline-flex items-center">
                    <TagIcon
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2.5 size-3.5 text-(--tertiary)"
                    />
                    <select
                      aria-label="Filtrar por etiqueta"
                      className="field-input h-9 pl-8 pr-7 text-xs font-semibold"
                      onChange={(e) => setSelectedTagId(e.target.value)}
                      value={selectedTagId}
                    >
                      <option value="">Todas as etiquetas</option>
                      <option value="__none__">Sem etiqueta</option>
                      {tags.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <button
                  className="btn-quiet h-9 px-3 text-xs"
                  onClick={() => setManageOpen(true)}
                  type="button"
                >
                  Pastas e etiquetas
                </button>
              </div>
            </div>

            {/* Barra contextual de ações em lote */}
            {selectedIds.size > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-(--accent)/30 bg-(--accent-softer) px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2 font-bold text-(--accent-ink)">
                  <span>
                    {selectedIds.size}{" "}
                    {selectedIds.size === 1
                      ? "envelope selecionado"
                      : "envelopes selecionados"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pendingSelectedCount > 0 ? (
                    <button
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 font-bold text-(--fg) shadow-xs ring-1 ring-(--border) transition hover:bg-(--surface) disabled:opacity-50"
                      disabled={isBulkReminding}
                      onClick={() => void handleBulkRemind()}
                      type="button"
                    >
                      {isBulkReminding ? (
                        <Loader2Icon className="size-3.5 animate-spin" />
                      ) : (
                        <BellIcon className="size-3.5 text-(--accent)" />
                      )}
                      Reenviar lembrete ({pendingSelectedCount})
                    </button>
                  ) : null}
                  <button
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 font-bold text-(--fg) shadow-xs ring-1 ring-(--border) transition hover:bg-(--surface)"
                    onClick={handleExportCsv}
                    type="button"
                  >
                    <FileSpreadsheetIcon className="size-3.5 text-emerald-700" />
                    Exportar CSV
                  </button>
                  <button
                    className="h-8 rounded-lg px-2.5 font-semibold text-(--secondary) hover:text-(--fg)"
                    onClick={() => setSelectedIds(new Set())}
                    type="button"
                  >
                    Limpar
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* Lista / Tabela de Envelopes */}
          {isLoadingList ? (
            <div className="flex items-center justify-center gap-2.5 py-16 text-sm text-(--secondary)">
              <Loader2Icon className="size-5 animate-spin text-(--accent)" />
              Atualizando envelopes…
            </div>
          ) : visibleEnvelopes.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-base font-bold text-(--fg)">
                Nenhum envelope encontrado
              </p>
              <p className="mt-1 text-sm text-(--secondary)">
                Ajuste os filtros ou a busca para ver outros documentos deste
                workspace.
              </p>
              <button
                className="btn-quiet mt-4 text-xs"
                onClick={() => {
                  setSearchInput("");
                  setStatusChip("all");
                  setSelectedFolderId("");
                  setSelectedTagId("");
                  syncUrlAndFetch("all", "");
                }}
                type="button"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Table (md+) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-(--border) bg-(--surface-subtle) text-[0.7rem] font-bold uppercase tracking-wider text-(--tertiary)">
                      <th className="w-10 py-3 pl-5 pr-2">
                        <Checkbox
                          aria-label="Selecionar todos da página"
                          checked={allVisibleSelected}
                          onCheckedChange={toggleSelectAll}
                        />
                      </th>
                      <th className="px-3 py-3">Documento</th>
                      <th className="px-3 py-3">Signatários</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="py-3 pl-3 pr-5 text-right">
                        Ações rápidas
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-(--border)">
                    {visibleEnvelopes.map((envelope) => {
                      const signers = envelope.signers ?? [];
                      const pendingSigners = signers.filter(
                        (s) => s.signedAt === null,
                      );
                      const signedCount = signers.length - pendingSigners.length;
                      const isOverdue = isEnvelopeOverdue(envelope);
                      const isOpen =
                        envelope.status === "sent" && !envelope.expired;
                      const isSelected = selectedIds.has(envelope.id);
                      const lastRemindedAt = signers.reduce<number | null>(
                        (latest, s) => {
                          if (!s.lastNudgedAt) return latest;
                          return latest === null || s.lastNudgedAt > latest
                            ? s.lastNudgedAt
                            : latest;
                        },
                        null,
                      );

                      return (
                        <tr
                          className={cn(
                            "cursor-pointer transition hover:bg-slate-50/90",
                            isSelected && "bg-(--accent-softer)/50",
                          )}
                          key={envelope.id}
                          onClick={() =>
                            router.push(
                              `/envelopes/${encodeURIComponent(envelope.id)}`,
                            )
                          }
                        >
                          <td
                            className="py-3.5 pl-5 pr-2 align-middle"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Checkbox
                              aria-label={`Selecionar ${envelope.title}`}
                              checked={isSelected}
                              onCheckedChange={() =>
                                toggleSelectOne(envelope.id)
                              }
                            />
                          </td>

                          {/* 1. Documento */}
                          <td className="max-w-[340px] px-3 py-3.5 align-middle">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-bold text-(--fg)">
                                {envelope.title}
                              </span>
                              {isOverdue ? (
                                <span
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-900"
                                  title={`Pendente há mais de ${OVERDUE_DAYS} dias`}
                                >
                                  <ClockIcon className="size-3" />
                                  Atrasado
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-(--tertiary)">
                              <span title={envelope.createdAtLabel}>
                                {envelope.createdAt
                                  ? `${formatRelativeTimePtBr(envelope.createdAt)} · ${envelope.createdAtLabel}`
                                  : envelope.createdAtLabel}
                              </span>
                              {envelope.senderLabel ? (
                                <span>· {envelope.senderLabel}</span>
                              ) : null}
                            </div>
                            {envelope.folder ||
                            (envelope.tags && envelope.tags.length > 0) ? (
                              <div
                                className="mt-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <EnvelopeOrganizationBadges
                                  folder={envelope.folder ?? null}
                                  tags={envelope.tags ?? []}
                                />
                              </div>
                            ) : null}
                          </td>

                          {/* 2. Progresso de Signatários */}
                          <td className="px-3 py-3.5 align-middle">
                            <div className="group relative inline-flex items-center gap-2.5">
                              <span className="rounded-md bg-(--surface-subtle) px-2 py-0.5 text-xs font-bold text-(--fg) tabular-nums">
                                {signedCount}/{signers.length}
                              </span>
                              <div className="flex -space-x-1.5">
                                {signers.slice(0, 4).map((signer) => {
                                  const done = signer.signedAt !== null;
                                  return (
                                    <span
                                      className={cn(
                                        "inline-flex size-7 items-center justify-center rounded-full border-2 border-white text-[0.65rem] font-extrabold",
                                        done
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-amber-100 text-amber-900",
                                      )}
                                      key={signer.id}
                                    >
                                      {getInitials(signer.name, { max: 2 }) ||
                                        "?"}
                                    </span>
                                  );
                                })}
                                {signers.length > 4 ? (
                                  <span className="inline-flex size-7 items-center justify-center rounded-full border-2 border-white bg-slate-200 text-[0.65rem] font-bold text-slate-700">
                                    +{signers.length - 4}
                                  </span>
                                ) : null}
                              </div>

                              {/* Tooltip de signatários no hover */}
                              {signers.length > 0 ? (
                                <div className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-(--border) bg-white p-3 text-xs shadow-lg opacity-0 transition group-hover:visible group-hover:opacity-100">
                                  <p className="mb-1.5 text-[0.6875rem] font-bold uppercase tracking-wider text-(--tertiary)">
                                    Signatários
                                  </p>
                                  <ul className="space-y-1.5">
                                    {signers.map((s) => (
                                      <li
                                        className="flex items-center justify-between gap-2"
                                        key={s.id}
                                      >
                                        <span className="truncate font-semibold text-(--fg)">
                                          {s.name}{" "}
                                          <span className="font-normal text-(--tertiary)">
                                            ({formatSignerRoleLabel(s.role)})
                                          </span>
                                        </span>
                                        <span
                                          className={
                                            s.signedAt
                                              ? "shrink-0 font-bold text-emerald-700"
                                              : "shrink-0 font-semibold text-amber-700"
                                          }
                                        >
                                          {s.signedAt
                                            ? `Assinado ${formatShortDatePtBr(s.signedAt)}`
                                            : "Pendente"}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}
                            </div>
                          </td>

                          {/* 3. Status */}
                          <td className="px-3 py-3.5 align-middle">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${statusBadgeStyle(envelope)}`}
                            >
                              {formatEnvelopeStatusPtBr(envelope)}
                            </span>
                          </td>

                          {/* 4. Ações rápidas de 1 clique */}
                          <td
                            className="py-3.5 pl-3 pr-5 text-right align-middle"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {/* Copiar link do signatário pendente */}
                              {isOpen && pendingSigners.length === 1 ? (
                                (() => {
                                  const target = pendingSigners[0]!;
                                  const key = `${envelope.id}:${target.id}`;
                                  const isCopied = copiedKey === key;
                                  const isCopying = copyingKey === key;
                                  return (
                                    <button
                                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                                      disabled={isCopying}
                                      onClick={() =>
                                        void handleCopySignerLink(
                                          envelope.id,
                                          target.id,
                                        )
                                      }
                                      title={`Copiar link de ${target.name}`}
                                      type="button"
                                    >
                                      {isCopied ? (
                                        <>
                                          <CheckIcon className="size-3.5 text-emerald-600" />
                                          Copiado!
                                        </>
                                      ) : (
                                        <>
                                          <CopyIcon className="size-3.5" />
                                          Copiar link
                                        </>
                                      )}
                                    </button>
                                  );
                                })()
                              ) : isOpen && pendingSigners.length > 1 ? (
                                <div className="relative">
                                  <button
                                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--fg) transition hover:bg-(--surface)"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenCopyPopoverId((curr) =>
                                        curr === envelope.id
                                          ? null
                                          : envelope.id,
                                      );
                                    }}
                                    type="button"
                                  >
                                    <CopyIcon className="size-3.5" />
                                    Copiar link ({pendingSigners.length})
                                  </button>
                                  {openCopyPopoverId === envelope.id ? (
                                    <div
                                      className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-(--border) bg-white p-2.5 text-left shadow-xl"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <p className="mb-1.5 px-1 text-[0.6875rem] font-bold uppercase tracking-wider text-(--tertiary)">
                                        Signatários pendentes
                                      </p>
                                      <ul className="space-y-1">
                                        {pendingSigners.map((ps) => {
                                          const key = `${envelope.id}:${ps.id}`;
                                          const isCopied = copiedKey === key;
                                          return (
                                            <li
                                              className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-(--surface-subtle)"
                                              key={ps.id}
                                            >
                                              <span className="truncate text-xs font-semibold text-(--fg)">
                                                {ps.name}
                                              </span>
                                              <button
                                                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-(--border) bg-white px-2 py-1 text-[0.7rem] font-bold text-(--fg) hover:bg-(--surface)"
                                                onClick={() =>
                                                  void handleCopySignerLink(
                                                    envelope.id,
                                                    ps.id,
                                                  )
                                                }
                                                type="button"
                                              >
                                                {isCopied ? (
                                                  <>
                                                    <CheckIcon className="size-3 text-emerald-600" />
                                                    Copiado!
                                                  </>
                                                ) : (
                                                  <>
                                                    <CopyIcon className="size-3" />
                                                    Copiar
                                                  </>
                                                )}
                                              </button>
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    </div>
                                  ) : null}
                                </div>
                              ) : null}

                              {/* Reenviar lembrete (apenas pendentes) */}
                              {isOpen && pendingSigners.length > 0 ? (
                                <button
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--secondary) transition hover:text-(--fg) disabled:opacity-50"
                                  disabled={remindingId === envelope.id}
                                  onClick={() =>
                                    void handleRemindSingle(envelope.id)
                                  }
                                  title={
                                    lastRemindedAt
                                      ? `Último lembrete ${formatRelativeTimePtBr(lastRemindedAt)}`
                                      : "Reenviar lembrete"
                                  }
                                  type="button"
                                >
                                  {remindingId === envelope.id ? (
                                    <Loader2Icon className="size-3.5 animate-spin" />
                                  ) : (
                                    <BellIcon className="size-3.5" />
                                  )}
                                  <span>
                                    {lastRemindedAt
                                      ? `Enviado ${formatRelativeTimePtBr(lastRemindedAt)}`
                                      : "Lembrete"}
                                  </span>
                                </button>
                              ) : null}

                              {/* Baixar PDF assinado (apenas concluídos) */}
                              {envelope.status === "completed" ? (
                                <a
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--fg) transition hover:bg-(--surface)"
                                  href={`/api/envelopes/${encodeURIComponent(envelope.id)}/download?type=signed`}
                                >
                                  <DownloadIcon className="size-3.5 text-emerald-700" />
                                  Baixar PDF
                                </a>
                              ) : null}

                              {/* Menu ... para ações secundárias */}
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    aria-label={`Mais ações para ${envelope.title}`}
                                    className="inline-flex size-8 items-center justify-center rounded-lg border border-transparent text-(--tertiary) transition hover:border-(--border) hover:bg-white hover:text-(--fg)"
                                    type="button"
                                  >
                                    <MoreHorizontalIcon className="size-4" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56">
                                  {resolvedCanEdit &&
                                  envelope.status === "draft" ? (
                                    <DropdownMenuItem asChild>
                                      <Link
                                        className="flex items-center gap-2"
                                        href={`/envelopes/${encodeURIComponent(envelope.id)}/prepare`}
                                      >
                                        <PencilIcon className="h-4 w-4" />
                                        Editar
                                      </Link>
                                    </DropdownMenuItem>
                                  ) : resolvedCanEdit &&
                                    isOpen &&
                                    signers.every((s) => s.signedAt === null) ? (
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        void handleEditSentAsDraft(envelope.id)
                                      }
                                    >
                                      <PencilIcon className="h-4 w-4" />
                                      Editar
                                    </DropdownMenuItem>
                                  ) : null}
                                  {isOpen &&
                                  resolvedCanInPerson &&
                                  pendingSigners.length > 0 ? (
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        void handleStartInPerson(
                                          envelope.id,
                                          pendingSigners[0]!.id,
                                        )
                                      }
                                    >
                                      <PenToolIcon className="h-4 w-4" />
                                      Assinar presencialmente
                                    </DropdownMenuItem>
                                  ) : null}
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      setDrawerEnvelopeId(envelope.id)
                                    }
                                  >
                                    <ExternalLinkIcon className="size-4" />
                                    Resumo rápido
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild>
                                    <Link
                                      className="flex items-center gap-2"
                                      href={`/envelopes/${encodeURIComponent(envelope.id)}`}
                                    >
                                      <ExternalLinkIcon className="size-4" />
                                      Abrir documento
                                    </Link>
                                  </DropdownMenuItem>
                                  {isOpen ? (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        onSelect={() => setVoidTarget(envelope)}
                                        variant="destructive"
                                      >
                                        <BanIcon className="size-4" />
                                        Cancelar envelope
                                      </DropdownMenuItem>
                                    </>
                                  ) : null}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards (< md) */}
              <div className="divide-y divide-(--border) md:hidden">
                {visibleEnvelopes.map((envelope) => {
                  const signers = envelope.signers ?? [];
                  const pendingSigners = signers.filter(
                    (s) => s.signedAt === null,
                  );
                  const signedCount = signers.length - pendingSigners.length;
                  const isOverdue = isEnvelopeOverdue(envelope);
                  const isOpen =
                    envelope.status === "sent" && !envelope.expired;
                  const isSelected = selectedIds.has(envelope.id);

                  return (
                    <div
                      className={cn(
                        "cursor-pointer space-y-3 p-4 transition",
                        isSelected && "bg-(--accent-softer)/50",
                      )}
                      key={envelope.id}
                      onClick={() =>
                        router.push(
                          `/envelopes/${encodeURIComponent(envelope.id)}`,
                        )
                      }
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <div
                            className="pt-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Checkbox
                              aria-label={`Selecionar ${envelope.title}`}
                              checked={isSelected}
                              onCheckedChange={() =>
                                toggleSelectOne(envelope.id)
                              }
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-(--fg)">
                              {envelope.title}
                            </p>
                            <p className="mt-0.5 text-xs text-(--tertiary)">
                              {envelope.createdAt
                                ? formatRelativeTimePtBr(envelope.createdAt)
                                : envelope.createdAtLabel}{" "}
                              · {signedCount}/{signers.length} assinado(s)
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[0.7rem] font-bold ${statusBadgeStyle(envelope)}`}
                          >
                            {formatEnvelopeStatusPtBr(envelope)}
                          </span>
                          {isOverdue ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[0.65rem] font-bold text-amber-900">
                              Atrasado
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-2 pl-7"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isOpen && pendingSigners.length === 1 ? (
                          <button
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--fg)"
                            onClick={() =>
                              void handleCopySignerLink(
                                envelope.id,
                                pendingSigners[0]!.id,
                              )
                            }
                            type="button"
                          >
                            <CopyIcon className="size-3.5" />
                            Copiar link
                          </button>
                        ) : null}
                        {isOpen && pendingSigners.length > 0 ? (
                          <button
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--secondary)"
                            disabled={remindingId === envelope.id}
                            onClick={() => void handleRemindSingle(envelope.id)}
                            type="button"
                          >
                            <BellIcon className="size-3.5" />
                            Lembrete
                          </button>
                        ) : null}
                        {envelope.status === "completed" ? (
                          <a
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-(--border) bg-white px-2.5 text-xs font-semibold text-(--fg)"
                            href={`/api/envelopes/${encodeURIComponent(envelope.id)}/download?type=signed`}
                          >
                            <DownloadIcon className="size-3.5 text-emerald-700" />
                            Baixar PDF
                          </a>
                        ) : null}
                        <Link
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-(--accent)"
                          href={`/envelopes/${encodeURIComponent(envelope.id)}`}
                        >
                          Detalhes
                          <ExternalLinkIcon className="size-3" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Paginação */}
              {pagination?.newerHref || pagination?.olderHref ? (
                <div className="flex items-center justify-between border-t border-(--border) px-5 py-3.5">
                  <div>
                    {pagination.newerHref ? (
                      <Link
                        className="btn-quiet text-xs"
                        href={pagination.newerHref}
                      >
                        ← Mais recentes
                      </Link>
                    ) : null}
                  </div>
                  <div>
                    {pagination.olderHref ? (
                      <Link
                        className="btn-quiet text-xs"
                        href={pagination.olderHref}
                      >
                        Mais antigos →
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      )}

      {/* Drawer lateral de detalhes */}
      <EnvelopeDetailDrawer
        canEdit={resolvedCanEdit}
        canInPerson={resolvedCanInPerson}
        effectivePermissions={effectivePermissions}
        envelopeId={drawerEnvelopeId}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setDrawerEnvelopeId(null)}
        onEnvelopeMutated={() => {
          void fetchEnvelopes(statusChip, searchInput);
        }}
      />

      {/* Diálogo de confirmação de cancelamento via menu ... */}
      <Dialog
        onOpenChange={(open) => {
          if (!open && !isVoiding) {
            setVoidTarget(null);
          }
        }}
        open={voidTarget !== null}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancelar envelope?</DialogTitle>
            <DialogDescription>
              Os signatários de{" "}
              <strong>&ldquo;{voidTarget?.title}&rdquo;</strong> não poderão
              mais assinar este documento. Esta ação não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <ShellButton
              disabled={isVoiding}
              onClick={() => setVoidTarget(null)}
              type="button"
              variant="secondary"
            >
              Voltar
            </ShellButton>
            <ShellButton
              loading={isVoiding}
              onClick={() => void handleConfirmVoid()}
              type="button"
              variant="danger"
            >
              {isVoiding ? "Cancelando..." : "Sim, cancelar"}
            </ShellButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ManageOrganizationDialog
        folders={folders}
        onFoldersChange={setFolders}
        onOpenChange={setManageOpen}
        onTagsChange={setTags}
        open={manageOpen}
        tags={tags}
      />
    </div>
  );
}

function EmptyInstallState() {
  return (
    <section
      className="panel px-6 py-14 text-center sm:py-20"
      data-animate="enter"
      data-animate-delay="1"
    >
      <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
        Nenhum envelope ainda
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-6 text-(--secondary)">
        Ninguém criou um envelope neste departamento ainda.
      </p>
    </section>
  );
}

function EmptyDashboardState() {
  return (
    <section
      className="panel px-6 py-14 text-center sm:py-20"
      data-animate="enter"
      data-animate-delay="1"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-5 text-center">
        <span className="flex h-28 items-center justify-center">
          <DocumentThumbnail title="" />
        </span>
        <div className="space-y-2">
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            Nenhum documento ainda
          </h2>
          <p className="text-[0.9375rem] leading-6 text-(--secondary)">
            Envie um PDF e solicite assinaturas em minutos.
          </p>
        </div>
        <ShellButton href="/envelopes/new">
          <PlusIcon
            aria-hidden="true"
            className="size-[1.125rem]"
            strokeWidth={2.4}
          />
          Novo envelope
        </ShellButton>
      </div>
    </section>
  );
}
