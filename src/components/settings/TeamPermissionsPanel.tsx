"use client";

import {
  PencilIcon,
  PlusIcon,
  ShieldIcon,
  Trash2Icon,
  UserPlusIcon,
  UsersIcon,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { FieldShell, ShellButton } from "@/components/shared/form-shell";
import { UserAvatar } from "@/components/shared/UserAvatar";
import { WorkspaceInvitationsSection } from "@/components/settings/WorkspaceInvitationsSection";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import {
  PERMISSION_CATEGORIES,
  PERMISSION_METADATA,
  WORKSPACE_PERMISSIONS,
  type WorkspacePermission,
} from "@/lib/permissions";
import type { WorkspaceRoleRecord } from "@/lib/workspace-rbac";
import type { WorkspaceUserOption } from "@/lib/workspaces";

type MemberItem = {
  avatarUrl?: string | null;
  createdAt: number;
  email: string;
  name: string;
  role: "admin" | "member";
  roleId?: string | null;
  roleName?: string;
  roleSlug?: string;
  userId: string;
};

type SubTab = "members" | "roles";

type TeamPermissionsPanelProps = {
  workspaceId: string;
  workspaceName: string;
};

export function TeamPermissionsPanel({
  workspaceId,
  workspaceName,
}: TeamPermissionsPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>("members");
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [availableUsers, setAvailableUsers] = useState<WorkspaceUserOption[]>(
    [],
  );
  const [roles, setRoles] = useState<WorkspaceRoleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  // Add member form
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [isAddingMember, setIsAddingMember] = useState(false);

  // Role modal (create / edit)
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<WorkspaceRoleRecord | null>(
    null,
  );
  const [roleName, setRoleName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [rolePermissions, setRolePermissions] = useState<WorkspacePermission[]>(
    [],
  );
  const [isSavingRole, setIsSavingRole] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [membersRes, rolesRes] = await Promise.all([
        fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
          cache: "no-store",
        }),
        fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/roles`, {
          cache: "no-store",
        }),
      ]);
      const membersPayload = (await membersRes.json().catch(() => null)) as {
        availableUsers?: WorkspaceUserOption[];
        members?: MemberItem[];
      } | null;
      const rolesPayload = (await rolesRes.json().catch(() => null)) as {
        roles?: WorkspaceRoleRecord[];
      } | null;

      if (membersRes.ok && membersPayload) {
        setMembers(membersPayload.members ?? []);
        setAvailableUsers(membersPayload.availableUsers ?? []);
      }
      if (rolesRes.ok && rolesPayload?.roles) {
        setRoles(rolesPayload.roles);
        if (!selectedRoleId && rolesPayload.roles.length > 0) {
          const defaultOp =
            rolesPayload.roles.find((r) => r.slug === "operator") ??
            rolesPayload.roles[0]!;
          setSelectedRoleId(defaultOp.id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [selectedRoleId, workspaceId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const adminCount = members.filter((m) => m.role === "admin").length;

  async function handleAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUserId || isAddingMember) {
      return;
    }

    setIsAddingMember(true);
    setFeedback(null);

    try {
      const chosenRole = roles.find((r) => r.id === selectedRoleId);
      const legacyRole = chosenRole?.permissions.includes("workspace.members")
        ? "admin"
        : "member";
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/members`,
        {
          body: JSON.stringify({
            role: legacyRole,
            roleId: selectedRoleId || undefined,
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
        setFeedback({
          message: payload?.error ?? "Não foi possível adicionar o membro.",
          tone: "error",
        });
        return;
      }

      setSelectedUserId("");
      setFeedback({
        message: "Membro adicionado à empresa com sucesso.",
        tone: "success",
      });
      await loadData();
    } finally {
      setIsAddingMember(false);
    }
  }

  async function handleAssignRole(userId: string, nextRoleId: string) {
    setBusyId(userId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
        {
          body: JSON.stringify({ roleId: nextRoleId }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível atualizar o perfil.",
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: "Perfil do membro atualizado.",
        tone: "success",
      });
      await loadData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveMember(member: MemberItem) {
    if (member.role === "admin" && adminCount <= 1) {
      setFeedback({
        message: "Não é possível remover o último administrador da empresa.",
        tone: "error",
      });
      return;
    }

    setBusyId(member.userId);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(member.userId)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível remover o membro.",
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: `${member.name} foi removido de ${workspaceName}.`,
        tone: "success",
      });
      await loadData();
    } finally {
      setBusyId(null);
    }
  }

  function openCreateRole() {
    setEditingRole(null);
    setRoleName("");
    setRoleDescription("");
    setRolePermissions(["envelopes.create", "envelopes.download"]);
    setRoleModalOpen(true);
  }

  function openEditRole(role: WorkspaceRoleRecord) {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDescription(role.description ?? "");
    setRolePermissions([...role.permissions]);
    setRoleModalOpen(true);
  }

  function togglePermission(permission: WorkspacePermission) {
    if (editingRole?.isSystem) {
      return;
    }
    setRolePermissions((current) =>
      current.includes(permission)
        ? current.filter((item) => item !== permission)
        : [...current, permission],
    );
  }

  async function handleSaveRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingRole || !roleName.trim() || rolePermissions.length === 0) {
      return;
    }

    setIsSavingRole(true);
    setFeedback(null);

    try {
      const url = editingRole
        ? `/api/workspaces/${encodeURIComponent(workspaceId)}/roles/${encodeURIComponent(editingRole.id)}`
        : `/api/workspaces/${encodeURIComponent(workspaceId)}/roles`;
      const method = editingRole ? "PATCH" : "POST";

      const response = await fetch(url, {
        body: JSON.stringify({
          description: roleDescription.trim() || null,
          name: roleName.trim(),
          permissions: rolePermissions,
        }),
        headers: { "content-type": "application/json" },
        method,
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível salvar o perfil.",
          tone: "error",
        });
        return;
      }

      setRoleModalOpen(false);
      setFeedback({
        message: editingRole
          ? "Perfil atualizado com sucesso."
          : "Novo perfil criado com sucesso.",
        tone: "success",
      });
      await loadData();
    } finally {
      setIsSavingRole(false);
    }
  }

  async function handleDeleteRole(role: WorkspaceRoleRecord) {
    if (role.isSystem || role.memberCount > 0) {
      return;
    }

    setBusyId(role.id);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspaces/${encodeURIComponent(workspaceId)}/roles/${encodeURIComponent(role.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível excluir o perfil.",
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: `Perfil "${role.name}" excluído.`,
        tone: "success",
      });
      await loadData();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="panel space-y-6 p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <p className="section-eyebrow">Departamento: {workspaceName}</p>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-(--fg)">
            Equipe & Permissões
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-(--secondary)">
            Gerencie quem tem acesso a esta empresa e defina exatamente o que
            cada perfil (alçada) pode visualizar ou executar.
          </p>
        </div>

        {/* Sub-abas internas */}
        <div
          className="inline-flex rounded-xl bg-(--surface) p-1"
          role="tablist"
        >
          <button
            aria-selected={subTab === "members"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition",
              subTab === "members"
                ? "bg-(--paper) text-(--fg) shadow-xs"
                : "text-(--secondary) hover:text-(--fg)",
            )}
            onClick={() => setSubTab("members")}
            role="tab"
            type="button"
          >
            <UsersIcon className="size-3.5" />
            Membros ({members.length})
          </button>
          <button
            aria-selected={subTab === "roles"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition",
              subTab === "roles"
                ? "bg-(--paper) text-(--fg) shadow-xs"
                : "text-(--secondary) hover:text-(--fg)",
            )}
            onClick={() => setSubTab("roles")}
            role="tab"
            type="button"
          >
            <ShieldIcon className="size-3.5" />
            Perfis & Alçadas ({roles.length})
          </button>
        </div>
      </div>

      {feedback ? (
        <p
          className={cn(
            "notice",
            feedback.tone === "success" ? "notice-success" : "notice-danger",
          )}
          role={feedback.tone === "error" ? "alert" : "status"}
        >
          {feedback.message}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-(--secondary)">Carregando equipe e perfis…</p>
      ) : subTab === "members" ? (
        <div className="space-y-6">
          {/* Adicionar membro */}
          {availableUsers.length > 0 ? (
            <form
              className="flex flex-wrap items-end gap-3 rounded-2xl border border-(--border) bg-(--surface)/50 p-4"
              onSubmit={handleAddMember}
            >
              <label className="min-w-52 flex-1 space-y-1">
                <span className="text-xs font-semibold text-(--secondary)">
                  Adicionar usuário existente
                </span>
                <select
                  className="field-input w-full"
                  disabled={isAddingMember}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  value={selectedUserId}
                >
                  <option value="">Selecione um usuário…</option>
                  {availableUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name} ({user.email})
                    </option>
                  ))}
                </select>
              </label>
              <label className="w-56 space-y-1">
                <span className="text-xs font-semibold text-(--secondary)">
                  Perfil (Alçada)
                </span>
                <select
                  className="field-input w-full"
                  disabled={isAddingMember}
                  onChange={(e) => setSelectedRoleId(e.target.value)}
                  value={selectedRoleId}
                >
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </label>
              <ShellButton
                disabled={!selectedUserId || isAddingMember}
                loading={isAddingMember}
                type="submit"
              >
                <UserPlusIcon className="size-4" />
                Adicionar
              </ShellButton>
            </form>
          ) : null}

          {/* Lista de membros */}
          <ul className="divide-y divide-(--border) rounded-2xl border border-(--border) bg-(--paper)">
            {members.map((member) => {
              const isLastAdmin = member.role === "admin" && adminCount <= 1;
              return (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  key={member.userId}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar
                      avatarUrl={member.avatarUrl}
                      name={member.name}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-(--fg)">
                        {member.name}
                      </p>
                      <p className="truncate text-xs text-(--secondary)">
                        {member.email}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Perfil de ${member.name}`}
                      className="field-input h-9 min-w-44 py-1 text-xs font-semibold"
                      disabled={busyId === member.userId || isLastAdmin}
                      onChange={(e) =>
                        void handleAssignRole(member.userId, e.target.value)
                      }
                      title={
                        isLastAdmin
                          ? "Último administrador da empresa"
                          : "Alterar perfil de acesso"
                      }
                      value={member.roleId ?? ""}
                    >
                      {roles.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.name}
                        </option>
                      ))}
                    </select>

                    <button
                      aria-label={`Remover ${member.name}`}
                      className="btn-quiet btn-quiet-danger h-9 px-2.5 text-xs disabled:opacity-40"
                      disabled={busyId === member.userId || isLastAdmin}
                      onClick={() => void handleRemoveMember(member)}
                      title={
                        isLastAdmin
                          ? "Não é possível remover o último administrador"
                          : "Remover membro"
                      }
                      type="button"
                    >
                      <Trash2Icon className="size-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <WorkspaceInvitationsSection
            roles={roles}
            workspaceId={workspaceId}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            <ShellButton onClick={openCreateRole} type="button">
              <PlusIcon className="size-4" />
              Novo Perfil
            </ShellButton>
          </div>

          <div className="grid gap-3">
            {roles.map((role) => (
              <div
                className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-(--border) bg-(--paper) p-4"
                key={role.id}
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-extrabold text-(--fg)">
                      {role.name}
                    </h3>
                    {role.isSystem ? (
                      <span className="rounded-full bg-(--accent-softer) px-2 py-0.5 text-[0.68rem] font-bold text-(--accent-ink)">
                        Sistema
                      </span>
                    ) : null}
                    <span className="rounded-full bg-(--surface-subtle) px-2 py-0.5 text-[0.68rem] font-semibold text-(--secondary)">
                      {role.memberCount}{" "}
                      {role.memberCount === 1 ? "membro" : "membros"}
                    </span>
                  </div>
                  {role.description ? (
                    <p className="text-xs text-(--secondary)">
                      {role.description}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {role.permissions.map((perm) => (
                      <span
                        className="rounded-md bg-(--surface) px-2 py-0.5 text-[0.68rem] font-semibold text-(--secondary)"
                        key={perm}
                      >
                        {PERMISSION_METADATA[perm]?.label ?? perm}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    className="btn-quiet h-8 px-3 text-xs"
                    onClick={() => openEditRole(role)}
                    type="button"
                  >
                    <PencilIcon className="size-3.5" />
                    Editar
                  </button>
                  <button
                    className="btn-quiet btn-quiet-danger h-8 px-3 text-xs disabled:opacity-40"
                    disabled={
                      role.isSystem ||
                      role.memberCount > 0 ||
                      busyId === role.id
                    }
                    onClick={() => void handleDeleteRole(role)}
                    title={
                      role.isSystem
                        ? "Perfil padrão do sistema não pode ser excluído"
                        : role.memberCount > 0
                          ? "Há membros vinculados a este perfil"
                          : "Excluir perfil"
                    }
                    type="button"
                  >
                    <Trash2Icon className="size-3.5" />
                    Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Perfil */}
      <Dialog onOpenChange={setRoleModalOpen} open={roleModalOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingRole ? `Editar perfil: ${editingRole.name}` : "Novo perfil de acesso"}
            </DialogTitle>
            <DialogDescription>
              Defina o nome e selecione as permissões que este perfil poderá
              executar em {workspaceName}.
            </DialogDescription>
          </DialogHeader>

          <form className="space-y-5" onSubmit={handleSaveRole}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FieldShell
                disabled={isSavingRole}
                label="Nome do perfil"
                name="role-name"
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="ex.: Financeiro"
                readOnly={false}
                value={roleName}
              />
              <FieldShell
                disabled={isSavingRole}
                label="Descrição (opcional)"
                name="role-description"
                onChange={(e) => setRoleDescription(e.target.value)}
                placeholder="Resumo das responsabilidades"
                readOnly={false}
                value={roleDescription}
              />
            </div>

            <div className="space-y-4">
              {PERMISSION_CATEGORIES.map((category) => {
                const items = WORKSPACE_PERMISSIONS.map(
                  (id) => PERMISSION_METADATA[id],
                ).filter((meta) => meta.category === category.id);

                return (
                  <fieldset
                    className="space-y-2 rounded-xl border border-(--border) p-3.5"
                    key={category.id}
                  >
                    <legend className="px-1 text-xs font-extrabold uppercase tracking-wider text-(--tertiary)">
                      {category.label}
                    </legend>
                    <div className="grid gap-2">
                      {items.map((perm) => {
                        const checked = rolePermissions.includes(perm.id);
                        return (
                          <label
                            className="flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 text-sm transition hover:bg-(--surface)"
                            key={perm.id}
                          >
                            <input
                              checked={checked}
                              className="mt-0.5 size-4 accent-(--accent)"
                              disabled={isSavingRole || editingRole?.isSystem}
                              onChange={() => togglePermission(perm.id)}
                              type="checkbox"
                            />
                            <span className="space-y-0.5">
                              <span className="block text-xs font-bold text-(--fg)">
                                {perm.label}
                              </span>
                              <span className="block text-[0.72rem] text-(--secondary)">
                                {perm.description}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </div>

            <DialogFooter className="gap-2">
              <ShellButton
                disabled={isSavingRole}
                onClick={() => setRoleModalOpen(false)}
                type="button"
                variant="secondary"
              >
                Cancelar
              </ShellButton>
              <ShellButton
                disabled={
                  isSavingRole ||
                  roleName.trim().length < 2 ||
                  rolePermissions.length === 0
                }
                loading={isSavingRole}
                type="submit"
              >
                {editingRole ? "Salvar perfil" : "Criar perfil"}
              </ShellButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
