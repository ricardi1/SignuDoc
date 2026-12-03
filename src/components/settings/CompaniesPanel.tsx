"use client";

import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ManagedWorkspaceRecord } from "@/lib/workspaces";

type CompaniesPanelProps = {
  activeWorkspaceId: string;
  defaultBrandColor?: string | null;
};

type Feedback = {
  message: string;
  tone: "error" | "success";
} | null;

function slugifyInput(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function CompaniesPanel({
  activeWorkspaceId,
  defaultBrandColor,
}: CompaniesPanelProps) {
  const [workspaces, setWorkspaces] = useState<ManagedWorkspaceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  // Modal state (create or edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingWorkspace, setEditingWorkspace] =
    useState<ManagedWorkspaceRecord | null>(null);
  const [formName, setFormName] = useState("");
  const [formSlug, setFormSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [formDescription, setFormDescription] = useState("");
  const [switchAfterCreate, setSwitchAfterCreate] = useState(true);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/workspaces", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        workspaces?: ManagedWorkspaceRecord[];
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível carregar as empresas.",
          tone: "error",
        });
        return;
      }

      setWorkspaces(payload?.workspaces ?? []);
    } catch {
      setFeedback({
        message: "Erro de comunicação ao carregar as empresas.",
        tone: "error",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  function openCreateModal() {
    setEditingWorkspace(null);
    setFormName("");
    setFormSlug("");
    setSlugTouched(false);
    setFormDescription("");
    setSwitchAfterCreate(true);
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(workspace: ManagedWorkspaceRecord) {
    setEditingWorkspace(workspace);
    setFormName(workspace.name);
    setFormSlug(workspace.slug);
    setSlugTouched(true);
    setFormDescription(workspace.description ?? "");
    setSwitchAfterCreate(false);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleSwitchWorkspace(workspaceId: string) {
    if (switchingId || workspaceId === activeWorkspaceId) {
      return;
    }

    setSwitchingId(workspaceId);
    setFeedback(null);

    try {
      const response = await fetch("/api/workspaces/active", {
        body: JSON.stringify({ workspaceId }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setFeedback({
          message: payload?.error ?? "Não foi possível alternar de empresa.",
          tone: "error",
        });
        return;
      }

      window.location.reload();
    } catch {
      setFeedback({
        message: "Erro de comunicação ao alternar de empresa.",
        tone: "error",
      });
    } finally {
      setSwitchingId(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) {
      return;
    }

    const trimmedName = formName.trim();
    const normalizedSlug = formSlug.trim().toLowerCase();
    const trimmedDescription = formDescription.trim();

    if (trimmedName.length < 2) {
      setModalError("Informe um nome com pelo menos 2 caracteres.");
      return;
    }

    if (normalizedSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedSlug)) {
      setModalError(
        "O slug deve conter apenas letras minúsculas (a-z), números (0-9) e hífens.",
      );
      return;
    }

    setIsSaving(true);
    setModalError(null);
    setFeedback(null);

    try {
      if (editingWorkspace) {
        const response = await fetch(
          `/api/workspaces/${encodeURIComponent(editingWorkspace.id)}`,
          {
            body: JSON.stringify({
              description: trimmedDescription || null,
              name: trimmedName,
              slug: normalizedSlug || editingWorkspace.slug,
            }),
            headers: { "content-type": "application/json" },
            method: "PATCH",
          },
        );
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          workspace?: ManagedWorkspaceRecord;
        } | null;

        if (!response.ok || !payload?.workspace) {
          setModalError(
            payload?.error ?? "Não foi possível atualizar a empresa.",
          );
          return;
        }

        setModalOpen(false);
        setFeedback({
          message: `Empresa "${payload.workspace.name}" atualizada com sucesso.`,
          tone: "success",
        });
        await loadWorkspaces();
        if (editingWorkspace.id === activeWorkspaceId) {
          window.location.reload();
        }
        return;
      }

      // Create new company
      const response = await fetch("/api/workspaces", {
        body: JSON.stringify({
          description: trimmedDescription || null,
          name: trimmedName,
          ...(normalizedSlug ? { slug: normalizedSlug } : {}),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        workspace?: ManagedWorkspaceRecord;
      } | null;

      if (!response.ok || !payload?.workspace) {
        setModalError(payload?.error ?? "Não foi possível criar a empresa.");
        return;
      }

      const created = payload.workspace;
      setModalOpen(false);

      if (switchAfterCreate) {
        const switchResponse = await fetch("/api/workspaces/active", {
          body: JSON.stringify({ workspaceId: created.id }),
          headers: { "content-type": "application/json" },
          method: "POST",
        });

        if (switchResponse.ok) {
          window.location.reload();
          return;
        }
      }

      setFeedback({
        message: `Empresa "${created.name}" criada com sucesso.`,
        tone: "success",
      });
      await loadWorkspaces();
    } catch {
      setModalError("Erro de comunicação ao salvar a empresa.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="space-y-5">
      <div className="panel space-y-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-(--border) pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Building2
                aria-hidden="true"
                className="size-5 text-(--accent)"
              />
              <h2 className="text-lg font-extrabold tracking-[-0.02em] text-(--fg)">
                Empresas (Workspaces)
              </h2>
            </div>
            <p className="text-sm text-(--secondary)">
              Cadastre e gerencie empresas independentes no mesmo deploy, cada
              uma com sua própria marca, chaves de API, webhooks, envelopes e
              equipe isolados.
            </p>
          </div>

          <ShellButton onClick={openCreateModal} type="button" variant="primary">
            <Plus aria-hidden="true" className="size-4" />
            Nova empresa
          </ShellButton>
        </div>

        {feedback ? (
          <div
            className={
              feedback.tone === "error"
                ? "notice notice-error"
                : "notice notice-success"
            }
            role="status"
          >
            {feedback.message}
          </div>
        ) : null}

        {isLoading ? (
          <div className="flex items-center gap-2.5 py-8 text-sm text-(--secondary)">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Carregando empresas cadastradas...
          </div>
        ) : workspaces.length === 0 ? (
          <div className="rounded-xl border border-dashed border-(--border) p-8 text-center">
            <p className="text-sm font-semibold text-(--fg)">
              Nenhuma empresa cadastrada ainda.
            </p>
            <p className="mt-1 text-xs text-(--tertiary)">
              Clique em &ldquo;Nova empresa&rdquo; para criar o primeiro
              workspace independente.
            </p>
          </div>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2">
            {workspaces.map((workspace) => {
              const isActive = workspace.id === activeWorkspaceId;
              const isSwitchingThis = switchingId === workspace.id;
              const accentColor =
                workspace.brandColor || defaultBrandColor || "#4f46e5";

              return (
                <article
                  className={
                    isActive
                      ? "flex flex-col justify-between gap-4 rounded-2xl border border-(--accent)/35 bg-(--accent-softer)/30 p-4 shadow-xs"
                      : "flex flex-col justify-between gap-4 rounded-2xl border border-(--border) bg-(--paper) p-4 shadow-xs transition hover:border-(--border-strong)"
                  }
                  key={workspace.id}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        {workspace.logoUrl ? (
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-(--border) bg-white p-1">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              alt={`Logotipo de ${workspace.name}`}
                              className="max-h-7 max-w-7 object-contain"
                              src={workspace.logoUrl}
                            />
                          </div>
                        ) : (
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-(--border) bg-(--surface)">
                            <span
                              aria-hidden="true"
                              className="size-3.5 rounded-full ring-4 ring-black/5"
                              style={{ backgroundColor: accentColor }}
                            />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-sm font-bold text-(--fg)">
                              {workspace.name}
                            </h3>
                            {isActive ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-(--accent-soft) px-2 py-0.5 text-[0.6875rem] font-bold text-(--accent-ink)">
                                <CheckCircle2
                                  aria-hidden="true"
                                  className="size-3"
                                />
                                Ativa
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="rounded-md bg-(--surface) px-2 py-0.5 font-mono text-xs font-semibold text-(--secondary) ring-1 ring-(--border)">
                              {workspace.slug}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {workspace.description ? (
                      <p className="line-clamp-2 text-xs leading-5 text-(--secondary)">
                        {workspace.description}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-(--tertiary)">
                      <span className="inline-flex items-center gap-1.5">
                        <Users aria-hidden="true" className="size-3.5" />
                        {workspace.memberCount}{" "}
                        {workspace.memberCount === 1 ? "membro" : "membros"}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <FileText aria-hidden="true" className="size-3.5" />
                        {workspace.envelopeCount}{" "}
                        {workspace.envelopeCount === 1
                          ? "envelope"
                          : "envelopes"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-(--border)/70 pt-3">
                    <ShellButton
                      onClick={() => openEditModal(workspace)}
                      type="button"
                      variant="secondary"
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                      Editar
                    </ShellButton>
                    {!isActive ? (
                      <ShellButton
                        disabled={switchingId !== null}
                        onClick={() => void handleSwitchWorkspace(workspace.id)}
                        type="button"
                        variant="primary"
                      >
                        {isSwitchingThis ? (
                          <Loader2
                            aria-hidden="true"
                            className="size-3.5 animate-spin"
                          />
                        ) : (
                          <ArrowRightLeft
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        )}
                        {isSwitchingThis ? "Abrindo..." : "Abrir empresa"}
                      </ShellButton>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Nova empresa / Editar empresa */}
      <Dialog
        onOpenChange={(open) => {
          if (!isSaving) {
            setModalOpen(open);
          }
        }}
        open={modalOpen}
      >
        <DialogContent className="sm:max-w-lg">
          <form className="space-y-5" onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>
                {editingWorkspace ? "Editar empresa" : "Nova empresa"}
              </DialogTitle>
              <DialogDescription>
                {editingWorkspace
                  ? "Atualize o nome, slug ou descrição desta empresa."
                  : "Crie uma empresa independente com sua própria marca, equipe, chaves de API e webhooks."}
              </DialogDescription>
            </DialogHeader>

            {modalError ? (
              <div className="notice notice-error" role="alert">
                {modalError}
              </div>
            ) : null}

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  className="block text-sm font-semibold text-(--fg)"
                  htmlFor="company-name-input"
                >
                  Nome da empresa
                </label>
                <input
                  autoFocus
                  className="field-input w-full"
                  id="company-name-input"
                  maxLength={80}
                  onChange={(event) => {
                    const nextName = event.target.value;
                    setFormName(nextName);
                    if (!editingWorkspace && !slugTouched) {
                      setFormSlug(slugifyInput(nextName));
                    }
                  }}
                  placeholder="Ex.: Colégio Sete ou UniRios"
                  required
                  type="text"
                  value={formName}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  className="block text-sm font-semibold text-(--fg)"
                  htmlFor="company-slug-input"
                >
                  Slug
                </label>
                <input
                  className="field-input w-full font-mono"
                  id="company-slug-input"
                  maxLength={64}
                  onChange={(event) => {
                    setSlugTouched(true);
                    setFormSlug(
                      event.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]/g, ""),
                    );
                  }}
                  placeholder="ex: colegio-sete"
                  required
                  type="text"
                  value={formSlug}
                />
                <p className="text-xs text-(--tertiary)">
                  Será usado na rota do webhook:{" "}
                  <code className="rounded bg-(--surface) px-1.5 py-0.5 font-mono text-[0.75rem] text-(--fg)">
                    /webhooks/signudoc/{formSlug || "slug-da-empresa"}
                  </code>
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  className="block text-sm font-semibold text-(--fg)"
                  htmlFor="company-description-input"
                >
                  Descrição (opcional)
                </label>
                <textarea
                  className="field-input min-h-[76px] w-full resize-y"
                  id="company-description-input"
                  maxLength={240}
                  onChange={(event) => setFormDescription(event.target.value)}
                  placeholder="Unidade, filial ou observação interna..."
                  rows={2}
                  value={formDescription}
                />
              </div>

              {!editingWorkspace ? (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-(--border) bg-(--surface) px-3.5 py-2.5 text-sm font-medium text-(--fg)">
                  <input
                    checked={switchAfterCreate}
                    className="size-4 rounded border-(--border-strong) accent-(--accent)"
                    onChange={(event) =>
                      setSwitchAfterCreate(event.target.checked)
                    }
                    type="checkbox"
                  />
                  <span>Alternar para esta empresa após criar</span>
                </label>
              ) : null}
            </div>

            <DialogFooter className="gap-2">
              <ShellButton
                disabled={isSaving}
                onClick={() => setModalOpen(false)}
                type="button"
                variant="secondary"
              >
                Cancelar
              </ShellButton>
              <ShellButton disabled={isSaving} type="submit" variant="primary">
                {isSaving ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : null}
                {isSaving
                  ? "Salvando..."
                  : editingWorkspace
                    ? "Salvar alterações"
                    : "Criar empresa"}
              </ShellButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
