"use client";

import { Copy, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { DocumentThumbnail } from "@/components/shared/document-thumbnail";
import { ShellButton } from "@/components/shared/form-shell";
import { PageHeader } from "@/components/shared/page-header";
import { StatusPanel } from "@/components/shared/status-panel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PublicLinkDialog } from "@/components/templates/public-link-dialog";
import type { TemplateListItem } from "@/lib/templates";

type TemplatesShellProps = {
  canManageTemplates?: boolean;
  initialState?: "error";
  templates?: readonly TemplateListItem[];
};

const pageDescription =
  "Documentos que você envia com frequência neste departamento, com campos, anexos e ordem de assinatura já configurados.";

export function TemplatesShell({
  canManageTemplates = true,
  initialState,
  templates = [],
}: TemplatesShellProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<TemplateListItem | null>(
    null,
  );
  const [publicLinkTemplate, setPublicLinkTemplate] =
    useState<TemplateListItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((t) => {
      const hay = `${t.name} ${t.roleNames.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [search, templates]);

  async function handleDuplicate(template: TemplateListItem) {
    if (duplicatingId) return;
    setDuplicatingId(template.id);
    setToastMessage(null);
    try {
      const response = await fetch(
        `/api/templates/${encodeURIComponent(template.id)}/duplicate`,
        { method: "POST" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setToastMessage(
          data.error ?? "Não foi possível duplicar este modelo.",
        );
        return;
      }
      setToastMessage(`Modelo "${template.name}" duplicado com sucesso.`);
      router.refresh();
    } catch {
      setToastMessage("Não foi possível duplicar este modelo.");
    } finally {
      setDuplicatingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || isDeleting) {
      return;
    }

    setDeleteError(null);
    setIsDeleting(true);

    try {
      const response = await fetch(`/api/templates/${pendingDelete.id}`, {
        method: "DELETE",
      });

      // Already gone is as good as deleted.
      if (!response.ok && response.status !== 404) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;

        setDeleteError(payload?.error ?? "Não foi possível excluir este modelo.");
        return;
      }

      setPendingDelete(null);
      router.refresh();
    } catch {
      setDeleteError("Não foi possível excluir este modelo.");
    } finally {
      setIsDeleting(false);
    }
  }

  if (initialState === "error") {
    return (
      <div className="space-y-5">
        <PageHeader description={pageDescription} title="Modelos" />
        <StatusPanel
          action={{ href: "/templates", label: "Tentar novamente" }}
          description="Não foi possível carregar seus modelos. Tente novamente em instantes."
          title="Não foi possível carregar os modelos"
          tone="error"
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader description={pageDescription} title="Modelos" />

      {toastMessage ? (
        <div
          className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-800"
          role="status"
        >
          {toastMessage}
        </div>
      ) : null}

      {templates.length > 0 ? (
        <div className="relative max-w-md">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
          <input
            aria-label="Buscar modelos por nome ou papel"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome do modelo ou papel..."
            type="text"
            value={search}
          />
          {search ? (
            <button
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              onClick={() => setSearch("")}
              type="button"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}

      {templates.length === 0 ? (
        <section
          className="panel px-6 py-14 sm:py-16"
          data-animate="enter"
          data-animate-delay="1"
        >
          <div className="mx-auto flex max-w-lg flex-col items-center gap-5 text-center">
            <span className="flex h-28 items-center justify-center">
              <DocumentThumbnail title="" />
            </span>
            <div className="space-y-2">
              <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
                Nenhum modelo ainda
              </h2>
              <p className="text-[0.9375rem] leading-6 text-(--secondary)">
                Abra qualquer documento que você preparou ou enviou e escolha
                Salvar como modelo. Na próxima vez, basta informar quem vai
                assinar.
              </p>
            </div>
            <ShellButton href="/dashboard">Ir para documentos</ShellButton>
          </div>
        </section>
      ) : (
        <section
          className="panel p-5 sm:p-7"
          data-animate="enter"
          data-animate-delay="1"
        >
          <ul className="space-y-3">
            {filteredTemplates.map((template) => (
              <li
                className="well flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                key={template.id}
              >
                <div className="min-w-0 space-y-2">
                  <h2 className="truncate text-[1.0625rem] font-extrabold text-(--fg)">
                    {template.name}
                  </h2>
                  <p className="text-sm leading-6 text-(--secondary)">
                    {template.pageCountLabel} · {template.fieldCountLabel} ·
                    Salvo em {template.createdAtLabel}
                  </p>
                  <ul
                    aria-label={`Signatários em ${template.name}`}
                    className="flex flex-wrap gap-2"
                  >
                    {template.roleNames.map((roleName, index) => (
                      <li
                        className="pill pill-neutral"
                        key={`${String(index)}-${roleName}`}
                      >
                        {index + 1}. {roleName}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canManageTemplates ? (
                    <>
                      <button
                        aria-label={`Excluir o modelo ${template.name}`}
                        className="btn-quiet btn-quiet-danger min-h-11 px-4"
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete(template);
                        }}
                        type="button"
                      >
                        Excluir
                      </button>
                      <button
                        className="btn-quiet min-h-11 px-3.5"
                        disabled={duplicatingId === template.id}
                        onClick={() => void handleDuplicate(template)}
                        type="button"
                      >
                        <Copy aria-hidden="true" className="size-3.5" />
                        {duplicatingId === template.id
                          ? "Duplicando..."
                          : "Duplicar"}
                      </button>
                      <button
                        className="btn-quiet min-h-11 px-4"
                        onClick={() => setPublicLinkTemplate(template)}
                        type="button"
                      >
                        Link Público
                      </button>
                      <ShellButton
                        className="min-h-11"
                        href={`/templates/${template.id}/send-many`}
                        variant="secondary"
                      >
                        Envio em massa
                      </ShellButton>
                    </>
                  ) : null}
                  <ShellButton
                    className="min-h-11"
                    href={`/templates/${template.id}/use`}
                  >
                    Usar modelo
                  </ShellButton>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {publicLinkTemplate ? (
        <PublicLinkDialog
          onOpenChange={(open) => {
            if (!open) setPublicLinkTemplate(null);
          }}
          open
          templateId={publicLinkTemplate.id}
          templateName={publicLinkTemplate.name}
        />
      ) : null}

      {pendingDelete ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !isDeleting) {
              setPendingDelete(null);
            }
          }}
        >
          <DialogContent className="max-w-md sm:p-8" showCloseButton={false}>
            <div className="space-y-4">
              <DialogHeader className="space-y-3">
                <DialogTitle>Excluir este modelo?</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2 text-sm leading-6 text-(--secondary)">
                    <p>
                      &ldquo;{pendingDelete.name}&rdquo; será removido
                      permanentemente.
                    </p>
                    <p>
                      Os documentos que você já criou a partir dele não serão
                      afetados.
                    </p>
                  </div>
                </DialogDescription>
              </DialogHeader>

              {deleteError ? (
                <div className="notice notice-danger" role="alert">
                  <p>{deleteError}</p>
                </div>
              ) : null}

              <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
                <ShellButton
                  disabled={isDeleting}
                  onClick={() => setPendingDelete(null)}
                  variant="secondary"
                >
                  Cancelar
                </ShellButton>
                <ShellButton
                  loading={isDeleting}
                  onClick={handleConfirmDelete}
                  variant="danger"
                >
                  {isDeleting ? "Excluindo..." : "Excluir modelo"}
                </ShellButton>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
