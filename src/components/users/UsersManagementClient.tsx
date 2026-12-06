"use client";

import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  MoreHorizontal,
  Pencil,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type {
  ManagedCompanyOption,
  ManagedUserRecord,
  UserDisplayProfileKey,
} from "@/lib/users-management";

type UsersManagementClientProps = {
  initialActiveGlobalAdminCount: number;
  initialCompanies: ManagedCompanyOption[];
  initialUsers: ManagedUserRecord[];
  currentUserId: string;
  isGlobalAdmin: boolean;
};

const PROFILE_META: Record<
  UserDisplayProfileKey,
  { badgeClass: string; label: string }
> = {
  admin_global: {
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-800",
    label: "Administrador Geral",
  },
  company_admin: {
    badgeClass: "border-sky-200 bg-sky-50 text-sky-800",
    label: "Administrador de Empresa",
  },
  department_manager: {
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    label: "Gestor de Departamento",
  },
  operator: {
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
    label: "Operador",
  },
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "US";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function generateStrongPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*";
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(symbols),
    pick(symbols),
  ];
  for (let i = 0; i < 6; i += 1) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function UsersManagementClient({
  currentUserId,
  initialActiveGlobalAdminCount,
  initialCompanies,
  initialUsers,
  isGlobalAdmin,
}: UsersManagementClientProps) {
  const router = useRouter();
  const [users, setUsers] = useState<ManagedUserRecord[]>(initialUsers);
  const [activeGlobalAdminCount, setActiveGlobalAdminCount] = useState(
    initialActiveGlobalAdminCount,
  );

  // Filters
  const [search, setSearch] = useState("");
  const [profileFilter, setProfileFilter] = useState<string>("all");
  const [companyFilter, setCompanyFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "inactive" | "all">("active");

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<ManagedUserRecord | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);

  // Toggle Active Modal
  const [toggleTarget, setToggleTarget] = useState<ManagedUserRecord | null>(null);
  const [togglingUser, setTogglingUser] = useState(false);

  // Toast
  const [toast, setToast] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  useEffect(() => {
    setUsers(initialUsers);
    setActiveGlobalAdminCount(initialActiveGlobalAdminCount);
  }, [initialActiveGlobalAdminCount, initialUsers]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const showToast = (tone: "error" | "success", message: string) => {
    setToast({ message, tone });
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === "active" && !u.active) return false;
      if (statusFilter === "inactive" && u.active) return false;
      if (profileFilter !== "all" && u.displayProfile !== profileFilter) {
        return false;
      }
      if (companyFilter !== "all" && !u.isGlobalAdmin) {
        const matchesCompanyAdmin = u.companyAdmins.some(
          (c) => c.companyId === companyFilter,
        );
        const matchesDept = u.departmentAssignments.some(
          (d) => d.companyId === companyFilter,
        );
        if (!matchesCompanyAdmin && !matchesDept) return false;
      }
      if (q) {
        const hay = `${u.name} ${u.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [companyFilter, profileFilter, search, statusFilter, users]);

  const reloadUsers = async () => {
    const res = await fetch("/api/users", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        activeGlobalAdminCount: number;
        users: ManagedUserRecord[];
      };
      setUsers(data.users);
      setActiveGlobalAdminCount(data.activeGlobalAdminCount);
    }
  };

  const handleOpenResetPassword = (user: ManagedUserRecord) => {
    setResetTarget(user);
    setNewPassword(generateStrongPassword());
    setShowPassword(true);
    setCopiedPassword(false);
  };

  const handleConfirmResetPassword = async () => {
    if (!resetTarget || resettingPassword) return;
    if (newPassword.length < 8) {
      showToast("error", "A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    setResettingPassword(true);
    try {
      const res = await fetch(
        `/api/users/${encodeURIComponent(resetTarget.id)}/reset-password`,
        {
          body: JSON.stringify({ password: newPassword }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Não foi possível redefinir a senha.");
      }
      setResetTarget(null);
      showToast("success", `Senha redefinida para ${resetTarget.name}.`);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erro ao redefinir senha.",
      );
    } finally {
      setResettingPassword(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget || togglingUser) return;
    const nextActive = !toggleTarget.active;
    setTogglingUser(true);
    try {
      const res = await fetch(
        `/api/users/${encodeURIComponent(toggleTarget.id)}`,
        {
          body: JSON.stringify({ active: nextActive }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(
          data.error ?? "Não foi possível alterar o status do usuário.",
        );
      }
      setToggleTarget(null);
      await reloadUsers();
      router.refresh();
      showToast(
        "success",
        nextActive
          ? `${toggleTarget.name} foi reativado com sucesso.`
          : `${toggleTarget.name} foi desativado e desconectado.`,
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erro ao alterar status.",
      );
    } finally {
      setTogglingUser(false);
    }
  };

  const hasActiveFilters =
    search.trim().length > 0 ||
    profileFilter !== "all" ||
    companyFilter !== "all" ||
    statusFilter !== "active";

  return (
    <div className="space-y-6">
      {toast ? (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
          role="status"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{toast.message}</span>
        </div>
      ) : null}

      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Usuários e Perfis
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Gerencie quem pode acessar o SignuDoc, o perfil de cada colaborador e
            quais empresas e departamentos ele visualiza.
          </p>
        </div>
        <Link
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          href="/settings/usuarios/novo"
        >
          <UserPlus className="size-4" />
          <span>Novo Usuário</span>
        </Link>
      </div>

      {/* Barra de Busca e Filtros */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              aria-label="Buscar por nome ou e-mail"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome ou e-mail..."
              type="text"
              value={search}
            />
            {search ? (
              <button
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                onClick={() => setSearch("")}
                type="button"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>

          <select
            aria-label="Filtrar por perfil"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            onChange={(e) => setProfileFilter(e.target.value)}
            value={profileFilter}
          >
            <option value="all">Todos os perfis</option>
            {isGlobalAdmin ? (
              <option value="admin_global">Administrador Geral</option>
            ) : null}
            <option value="company_admin">Administrador de Empresa</option>
            <option value="department_manager">Gestor de Departamento</option>
            <option value="operator">Operador</option>
          </select>

          <select
            aria-label="Filtrar por empresa"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            onChange={(e) => setCompanyFilter(e.target.value)}
            value={companyFilter}
          >
            <option value="all">Todas as empresas</option>
            {initialCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por status"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            onChange={(e) =>
              setStatusFilter(e.target.value as "active" | "inactive" | "all")
            }
            value={statusFilter}
          >
            <option value="active">Somente ativos</option>
            <option value="inactive">Somente inativos</option>
            <option value="all">Ativos e inativos</option>
          </select>
        </div>
      </div>

      {/* Lista / Tabela de Usuários */}
      {filteredUsers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Users className="mx-auto size-10 text-slate-300" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            Nenhum usuário encontrado
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {hasActiveFilters
              ? "Tente ajustar os filtros ou a busca para encontrar outros colaboradores."
              : "Clique em “Novo Usuário” para cadastrar o primeiro colaborador."}
          </p>
          {hasActiveFilters ? (
            <button
              className="mt-4 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              onClick={() => {
                setSearch("");
                setProfileFilter("all");
                setCompanyFilter("all");
                setStatusFilter("active");
              }}
              type="button"
            >
              Limpar filtros
            </button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-5 py-3.5">Usuário</th>
                  <th className="px-4 py-3.5">Perfil</th>
                  <th className="px-4 py-3.5">Escopo de Acesso</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredUsers.map((user) => {
                  const profile = PROFILE_META[user.displayProfile];
                  const isSelf = user.id === currentUserId;
                  const isLastActiveAdmin =
                    user.isGlobalAdmin &&
                    user.active &&
                    activeGlobalAdminCount <= 1;
                  const cannotDeactivate =
                    user.active && (isSelf || isLastActiveAdmin);

                  // Build scope chips
                  const scopeItems: string[] = user.isGlobalAdmin
                    ? ["Todas as empresas"]
                    : user.companyAdmins.length > 0
                      ? user.companyAdmins.map((c) => c.companyName)
                      : user.departmentAssignments.map(
                          (d) =>
                            `${d.companyName} › ${d.workspaceName}${
                              d.role === "admin" ? " (Gestor)" : ""
                            }`,
                        );
                  const visibleChips = scopeItems.slice(0, 2);
                  const remainingCount = Math.max(0, scopeItems.length - 2);
                  const fullScopeTooltip = scopeItems.join(" • ");

                  return (
                    <tr
                      className="transition hover:bg-slate-50/70"
                      key={user.id}
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex size-10 shrink-0 items-center justify-center rounded-full border border-indigo-100 bg-indigo-50 text-xs font-bold text-indigo-700">
                            {getInitials(user.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-semibold text-slate-900">
                                {user.name}
                              </span>
                              {isSelf ? (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.6875rem] font-semibold text-slate-600">
                                  Você
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-xs text-slate-500">
                              {user.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${profile.badgeClass}`}
                        >
                          {user.isGlobalAdmin ? (
                            <ShieldCheck className="size-3.5" />
                          ) : null}
                          {profile.label}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        <div
                          className="flex flex-wrap items-center gap-1.5"
                          title={fullScopeTooltip}
                        >
                          {visibleChips.length === 0 ? (
                            <span className="text-xs italic text-slate-400">
                              Sem vínculo ativo
                            </span>
                          ) : (
                            <>
                              {visibleChips.map((chip) => (
                                <span
                                  className="inline-flex max-w-[210px] truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700"
                                  key={chip}
                                >
                                  {chip}
                                </span>
                              ))}
                              {remainingCount > 0 ? (
                                <span
                                  className="inline-flex cursor-help rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700"
                                  title={fullScopeTooltip}
                                >
                                  +{remainingCount}
                                </span>
                              ) : null}
                            </>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            user.active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${
                              user.active ? "bg-emerald-500" : "bg-slate-400"
                            }`}
                          />
                          {user.active ? "Ativo" : "Inativo"}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              aria-label={`Ações para ${user.name}`}
                              className="inline-flex size-8 items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-slate-200 hover:bg-white hover:text-slate-800"
                              type="button"
                            >
                              <MoreHorizontal className="size-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem asChild>
                              <Link
                                className="flex items-center gap-2"
                                href={`/settings/usuarios/${user.id}`}
                              >
                                <Pencil className="size-4" />
                                <span>Editar usuário e perfil</span>
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() => handleOpenResetPassword(user)}
                            >
                              <KeyRound className="size-4" />
                              <span>Redefinir senha</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              disabled={cannotDeactivate}
                              onSelect={() => setToggleTarget(user)}
                              title={
                                isSelf
                                  ? "Você não pode desativar a sua própria conta."
                                  : isLastActiveAdmin
                                    ? "Não é possível desativar o último Administrador Geral ativo."
                                    : undefined
                              }
                              variant={user.active ? "destructive" : "default"}
                            >
                              <Power className="size-4" />
                              <span>
                                {user.active
                                  ? "Desativar conta"
                                  : "Reativar conta"}
                              </span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Redefinir Senha */}
      {resetTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resettingPassword) {
              setResetTarget(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Redefinir senha
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Defina uma nova senha de acesso para{" "}
                  <strong>{resetTarget.name}</strong> ({resetTarget.email}).
                </p>
              </div>
              <button
                aria-label="Fechar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                disabled={resettingPassword}
                onClick={() => setResetTarget(null)}
                type="button"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <label
                className="block text-xs font-semibold text-slate-700"
                htmlFor="reset-password-input"
              >
                Nova senha (mínimo 8 caracteres)
              </label>
              <div className="relative">
                <input
                  autoFocus
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 font-mono text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="reset-password-input"
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setCopiedPassword(false);
                  }}
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                />
                <button
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  onClick={() => setShowPassword((v) => !v)}
                  type="button"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  onClick={() => {
                    setNewPassword(generateStrongPassword());
                    setShowPassword(true);
                    setCopiedPassword(false);
                  }}
                  type="button"
                >
                  <RefreshCw className="size-3.5" />
                  Gerar senha forte
                </button>
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  onClick={() => {
                    void navigator.clipboard.writeText(newPassword);
                    setCopiedPassword(true);
                  }}
                  type="button"
                >
                  <Copy className="size-3.5" />
                  {copiedPassword ? "Copiada!" : "Copiar senha"}
                </button>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                disabled={resettingPassword}
                onClick={() => setResetTarget(null)}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                disabled={resettingPassword}
                onClick={() => void handleConfirmResetPassword()}
                type="button"
              >
                {resettingPassword ? "Salvando..." : "Salvar nova senha"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Confirmar Desativação / Reativação */}
      {toggleTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !togglingUser) {
              setToggleTarget(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">
              {toggleTarget.active
                ? "Desativar conta de usuário?"
                : "Reativar conta de usuário?"}
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {toggleTarget.active ? (
                <>
                  <strong>{toggleTarget.name}</strong> perderá o acesso ao
                  sistema imediatamente e terá suas sessões encerradas. O
                  histórico de envelopes e auditorias será preservado.
                </>
              ) : (
                <>
                  <strong>{toggleTarget.name}</strong> voltará a poder entrar no
                  sistema com as permissões atualmente configuradas.
                </>
              )}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                disabled={togglingUser}
                onClick={() => setToggleTarget(null)}
                type="button"
              >
                Cancelar
              </button>
              <button
                className={`rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-xs disabled:opacity-60 ${
                  toggleTarget.active
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
                disabled={togglingUser}
                onClick={() => void handleConfirmToggleActive()}
                type="button"
              >
                {togglingUser
                  ? "Processando..."
                  : toggleTarget.active
                    ? "Desativar conta"
                    : "Reativar conta"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
