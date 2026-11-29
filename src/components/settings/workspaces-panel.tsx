"use client";

import { Building2, Pencil, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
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
import type {
  ManagedWorkspaceRecord,
  WorkspaceMemberRecord,
  WorkspaceRole,
  WorkspaceUserOption,
} from "@/lib/workspaces";

type WorkspacesPanelProps = {
  isGlobalAdmin: boolean;
};

type Feedback = {
  message: string;
  tone: "error" | "success";
} | null;

export function WorkspacesPanel({ isGlobalAdmin }: WorkspacesPanelProps) {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<ManagedWorkspaceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<Feedback>(null);

  // Create form (global admin only)
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  // Edit dialog
  const [editingWorkspace, setEditingWorkspace] =
    useState<ManagedWorkspaceRecord | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Delete confirmation dialog
  const [deletingWorkspace, setDeletingWorkspace] =
    useState<ManagedWorkspaceRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Members dialog
  const [membersWorkspace, setMembersWorkspace] =
    useState<ManagedWorkspaceRecord | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberRecord[]>([]);
  const [availableUsers, setAvailableUsers] = useState<WorkspaceUserOption[]>(
    [],
  );
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRole, setSelectedRole] = useState<WorkspaceRole>("member");
  const [isMutatingMember, setIsMutatingMember] = useState(false);
  const [memberFeedback, setMemberFeedback] = useState<Feedback>(null);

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
          message: payload?.error ?? "Não foi possível carregar os departamentos.",
          tone: "error",
        });
        return;
      }

      setWorkspaces(payload?.workspaces ?? []);
    } catch {
      setFeedback({
        message: "Não foi possível carregar os departamentos.",
        tone: "error",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  const loadMembers = useCallback(async (workspaceId: string) => {
    setIsLoadingMembers(true);
    setMemberFeedback(null);
    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/members`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => null)) as {
        availableUsers?: WorkspaceUserOption[];
        error?: string;
        members?: WorkspaceMemberRecord[];
      } | null;

      if (!response.ok) {
        setMemberFeedback({
          message:
            payload?.error ??
            "Não foi possível carregar os membros do departamento.",
          tone: "error",
        });
        return;
      }

      const nextAvailable = payload?.availableUsers ?? [];
      setMembers(payload?.members ?? []);
      setAvailableUsers(nextAvailable);
      setSelectedUserId(nextAvailable[0]?.id ?? "");
    } catch {
      setMemberFeedback({
        message: "Não foi possível carregar os membros do departamento.",
        tone: "error",
      });
    } finally {
      setIsLoadingMembers(false);
    }
  }, []);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isCreating || !newName.trim()) {
      return;
    }

    setIsCreating(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/workspaces", {
        body: JSON.stringify({
          description: newDescription.trim() || null,
          name: newName.trim(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        workspace?: ManagedWorkspaceRecord;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível criar o departamento.",
          tone: "error",
        });
        return;
      }

      setNewName("");
      setNewDescription("");
      setFeedback({
        message: `Departamento "${payload?.workspace?.name ?? newName.trim()}" criado com sucesso.`,
        tone: "success",
      });
      await loadWorkspaces();
      router.refresh();
    } finally {
      setIsCreating(false);
    }
  }

  function openEdit(workspace: ManagedWorkspaceRecord) {
    setEditingWorkspace(workspace);
    setEditName(workspace.name);
    setEditDescription(workspace.description ?? "");
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingWorkspace || isSavingEdit) {
      return;
    }

    setIsSavingEdit(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(editingWorkspace.id)}`,
        {
          body: JSON.stringify({
            description: editDescription.trim() || null,
            name: editName.trim(),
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
          message:
            payload?.error ?? "Não foi possível atualizar o departamento.",
          tone: "error",
        });
        return;
      }

      setEditingWorkspace(null);
      setFeedback({
        message: "Departamento atualizado com sucesso.",
        tone: "success",
      });
      await loadWorkspaces();
      router.refresh();
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingWorkspace || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(deletingWorkspace.id)}?confirm=true`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        movedEnvelopes?: number;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível excluir o departamento.",
          tone: "error",
        });
        return;
      }

      const movedCount = payload?.movedEnvelopes ?? 0;
      setDeletingWorkspace(null);
      setFeedback({
        message:
          movedCount > 0
            ? `Departamento excluído. ${movedCount} ${movedCount === 1 ? "envelope foi movido" : "envelopes foram movidos"} para o departamento padrão.`
            : "Departamento excluído com sucesso.",
        tone: "success",
      });
      await loadWorkspaces();
      router.refresh();
    } finally {
      setIsDeleting(false);
    }
  }

  function openMembers(workspace: ManagedWorkspaceRecord) {
    setMembersWorkspace(workspace);
    setSelectedRole("member");
    void loadMembers(workspace.id);
  }

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membersWorkspace || !selectedUserId || isMutatingMember) {
      return;
    }

    setIsMutatingMember(true);
    setMemberFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(membersWorkspace.id)}/members`,
        {
          body: JSON.stringify({
            role: selectedRole,
            userId: selectedUserId,
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setMemberFeedback({
          message:
            payload?.error ??
            "Não foi possível adicionar o usuário ao departamento.",
          tone: "error",
        });
        return;
      }

      setMemberFeedback({
        message: "Membro adicionado ao departamento.",
        tone: "success",
      });
      await Promise.all([loadMembers(membersWorkspace.id), loadWorkspaces()]);
      router.refresh();
    } finally {
      setIsMutatingMember(false);
    }
  }

  async function handleChangeMemberRole(
    userId: string,
    nextRole: WorkspaceRole,
  ) {
    if (!membersWorkspace || isMutatingMember) {
      return;
    }

    setIsMutatingMember(true);
    setMemberFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(membersWorkspace.id)}/members/${encodeURIComponent(userId)}`,
        {
          body: JSON.stringify({ role: nextRole }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setMemberFeedback({
          message: payload?.error ?? "Não foi possível alterar o papel.",
          tone: "error",
        });
        return;
      }

      setMembers((prev) =>
        prev.map((member) =>
          member.userId === userId ? { ...member, role: nextRole } : member,
        ),
      );
      setMemberFeedback({
        message: "Papel atualizado com sucesso.",
        tone: "success",
      });
    } finally {
      setIsMutatingMember(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!membersWorkspace || isMutatingMember) {
      return;
    }

    setIsMutatingMember(true);
    setMemberFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(membersWorkspace.id)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setMemberFeedback({
          message: payload?.error ?? "Não foi possível remover o membro.",
          tone: "error",
        });
        return;
      }

      setMemberFeedback({
        message: "Acesso removido do departamento.",
        tone: "success",
      });
      await Promise.all([loadMembers(membersWorkspace.id), loadWorkspaces()]);
      router.refresh();
    } finally {
      setIsMutatingMember(false);
    }
  }

  return (
    <section
      className="panel space-y-6 p-6 sm:p-8"
      id="departamentos"
    >
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <Building2 className="size-5 text-(--accent)" />
          <h2 className="text-xl font-extrabold tracking-[-0.02em] text-(--fg)">
            Departamentos
          </h2>
        </div>
        <p className="text-sm leading-6 text-(--secondary)">
          Organize envelopes, modelos, pastas, etiquetas e relatórios por
          departamento com visibilidade isolada entre equipes.
        </p>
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

      {isGlobalAdmin ? (
        <form
          className="grid gap-3 rounded-2xl border border-(--border) bg-(--surface-subtle) p-4 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end"
          onSubmit={(event) => {
            void handleCreate(event);
          }}
        >
          <FieldShell
            disabled={isCreating}
            label="Novo departamento"
            maxLength={80}
            name="workspace-name"
            onChange={(event) => setNewName(event.target.value)}
            placeholder="Ex.: Recursos Humanos, Jurídico"
            readOnly={false}
            type="text"
            value={newName}
          />
          <FieldShell
            disabled={isCreating}
            label="Descrição (opcional)"
            maxLength={240}
            name="workspace-description"
            onChange={(event) => setNewDescription(event.target.value)}
            placeholder="Finalidade ou equipe responsável"
            readOnly={false}
            type="text"
            value={newDescription}
          />
          <ShellButton
            disabled={isCreating || !newName.trim()}
            type="submit"
            variant="primary"
          >
            <Plus className="size-4" />
            {isCreating ? "Criando..." : "Criar"}
          </ShellButton>
        </form>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-(--tertiary)">
          Carregando departamentos...
        </p>
      ) : workspaces.length === 0 ? (
        <p className="text-sm text-(--tertiary)">
          Nenhum departamento disponível para gerenciamento.
        </p>
      ) : (
        <div className="divide-y divide-(--border) rounded-2xl border border-(--border) bg-(--surface)">
          {workspaces.map((workspace) => (
            <div
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              key={workspace.id}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-(--fg)">
                    {workspace.name}
                  </span>
                  <span className="rounded-full bg-(--surface-subtle) px-2 py-0.5 text-[0.7rem] font-semibold text-(--tertiary)">
                    /{workspace.slug}
                  </span>
                </div>
                {workspace.description ? (
                  <p className="text-xs text-(--secondary)">
                    {workspace.description}
                  </p>
                ) : null}
                <p className="text-xs text-(--tertiary)">
                  {workspace.memberCount}{" "}
                  {workspace.memberCount === 1 ? "membro" : "membros"} ·{" "}
                  {workspace.envelopeCount}{" "}
                  {workspace.envelopeCount === 1 ? "envelope" : "envelopes"}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <ShellButton
                  className="h-9 px-3 text-xs"
                  onClick={() => openMembers(workspace)}
                  type="button"
                  variant="secondary"
                >
                  <Users className="size-3.5" />
                  Membros
                </ShellButton>
                <ShellButton
                  className="h-9 px-3 text-xs"
                  onClick={() => openEdit(workspace)}
                  type="button"
                  variant="secondary"
                >
                  <Pencil className="size-3.5" />
                  Editar
                </ShellButton>
                {isGlobalAdmin ? (
                  <ShellButton
                    className="h-9 px-3 text-xs"
                    disabled={workspaces.length <= 1}
                    onClick={() => setDeletingWorkspace(workspace)}
                    type="button"
                    variant="danger"
                  >
                    <Trash2 className="size-3.5" />
                    Excluir
                  </ShellButton>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Edit Workspace Dialog */}
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setEditingWorkspace(null);
          }
        }}
        open={Boolean(editingWorkspace)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar departamento</DialogTitle>
            <DialogDescription>
              Atualize o nome e a descrição do departamento selecionado.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              void handleSaveEdit(event);
            }}
          >
            <FieldShell
              disabled={isSavingEdit}
              label="Nome do departamento"
              maxLength={80}
              name="edit-workspace-name"
              onChange={(event) => setEditName(event.target.value)}
              readOnly={false}
              type="text"
              value={editName}
            />
            <FieldShell
              disabled={isSavingEdit}
              label="Descrição (opcional)"
              maxLength={240}
              name="edit-workspace-description"
              onChange={(event) => setEditDescription(event.target.value)}
              readOnly={false}
              type="text"
              value={editDescription}
            />
            <DialogFooter>
              <ShellButton
                disabled={isSavingEdit}
                onClick={() => setEditingWorkspace(null)}
                type="button"
                variant="secondary"
              >
                Cancelar
              </ShellButton>
              <ShellButton
                disabled={isSavingEdit || !editName.trim()}
                type="submit"
                variant="primary"
              >
                {isSavingEdit ? "Salvando..." : "Salvar alterações"}
              </ShellButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Workspace Confirmation Dialog */}
      <Dialog
        onOpenChange={(open) => {
          if (!open && !isDeleting) {
            setDeletingWorkspace(null);
          }
        }}
        open={Boolean(deletingWorkspace)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir departamento</DialogTitle>
            <DialogDescription>
              {deletingWorkspace && deletingWorkspace.envelopeCount > 0
                ? `Atenção: o departamento "${deletingWorkspace.name}" ainda possui ${deletingWorkspace.envelopeCount} ${deletingWorkspace.envelopeCount === 1 ? "envelope" : "envelopes"}. Ao confirmar a exclusão, todos os envelopes, modelos, pastas, etiquetas e links públicos serão transferidos automaticamente para o departamento padrão.`
                : `Tem certeza de que deseja excluir o departamento "${deletingWorkspace?.name ?? ""}"? Esta ação não pode ser desfeita.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <ShellButton
              disabled={isDeleting}
              onClick={() => setDeletingWorkspace(null)}
              type="button"
              variant="secondary"
            >
              Cancelar
            </ShellButton>
            <ShellButton
              disabled={isDeleting}
              onClick={() => {
                void handleConfirmDelete();
              }}
              type="button"
              variant="danger"
            >
              {isDeleting ? "Excluindo..." : "Confirmar exclusão"}
            </ShellButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Members Dialog */}
      <Dialog
        onOpenChange={(open) => {
          if (!open) {
            setMembersWorkspace(null);
          }
        }}
        open={Boolean(membersWorkspace)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Membros — {membersWorkspace?.name ?? "Departamento"}
            </DialogTitle>
            <DialogDescription>
              Adicione usuários existentes, defina o papel (Administrador ou
              Membro) ou remova o acesso a este departamento.
            </DialogDescription>
          </DialogHeader>

          {memberFeedback ? (
            <p
              className={
                memberFeedback.tone === "error"
                  ? "notice notice-danger text-sm"
                  : "notice notice-success text-sm"
              }
              role="status"
            >
              {memberFeedback.message}
            </p>
          ) : null}

          <form
            className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end"
            onSubmit={(event) => {
              void handleAddMember(event);
            }}
          >
            <label className="flex flex-col gap-1 text-xs font-semibold text-(--secondary)">
              Usuário
              <select
                className="h-10 rounded-xl border border-(--border) bg-(--surface) px-3 text-sm font-normal text-(--fg)"
                disabled={isMutatingMember || availableUsers.length === 0}
                onChange={(event) => setSelectedUserId(event.target.value)}
                value={selectedUserId}
              >
                {availableUsers.length === 0 ? (
                  <option value="">Todos os usuários já são membros</option>
                ) : (
                  availableUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name} ({user.email})
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-(--secondary)">
              Papel
              <select
                className="h-10 rounded-xl border border-(--border) bg-(--surface) px-3 text-sm font-normal text-(--fg)"
                disabled={isMutatingMember}
                onChange={(event) =>
                  setSelectedRole(event.target.value as WorkspaceRole)
                }
                value={selectedRole}
              >
                <option value="member">Membro</option>
                <option value="admin">Administrador</option>
              </select>
            </label>

            <ShellButton
              disabled={isMutatingMember || !selectedUserId}
              type="submit"
              variant="primary"
            >
              <UserPlus className="size-4" />
              Adicionar
            </ShellButton>
          </form>

          <div className="max-h-72 overflow-y-auto divide-y divide-(--border) rounded-xl border border-(--border)">
            {isLoadingMembers ? (
              <p className="p-4 text-sm text-(--tertiary)">
                Carregando membros...
              </p>
            ) : members.length === 0 ? (
              <p className="p-4 text-sm text-(--tertiary)">
                Nenhum membro vinculado a este departamento.
              </p>
            ) : (
              members.map((member) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                  key={member.userId}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-(--fg)">
                      {member.name}
                    </p>
                    <p className="truncate text-xs text-(--tertiary)">
                      {member.email}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Papel de ${member.name}`}
                      className="h-8 rounded-lg border border-(--border) bg-(--surface) px-2 text-xs font-semibold text-(--fg)"
                      disabled={isMutatingMember}
                      onChange={(event) => {
                        void handleChangeMemberRole(
                          member.userId,
                          event.target.value as WorkspaceRole,
                        );
                      }}
                      value={member.role}
                    >
                      <option value="member">Membro</option>
                      <option value="admin">Administrador</option>
                    </select>
                    <ShellButton
                      className="h-8 px-2.5 text-xs"
                      disabled={isMutatingMember}
                      onClick={() => {
                        void handleRemoveMember(member.userId);
                      }}
                      type="button"
                      variant="danger"
                    >
                      Remover
                    </ShellButton>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
