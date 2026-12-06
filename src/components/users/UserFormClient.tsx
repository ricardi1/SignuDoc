"use client";

import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FolderKanban,
  Info,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import type {
  ManagedCompanyOption,
  ManagedUserRecord,
  UserAccessProfileType,
} from "@/lib/users-management";

type UserFormClientProps = {
  activeGlobalAdminCount: number;
  currentUserId: string;
  initialUser?: ManagedUserRecord | null;
  isGlobalAdmin: boolean;
  manageableCompanies: ManagedCompanyOption[];
  mode: "create" | "edit";
};

function formatCnpjDisplay(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "").slice(0, 14);
  if (digits.length !== 14) return raw;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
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

export function UserFormClient({
  activeGlobalAdminCount,
  currentUserId,
  initialUser = null,
  isGlobalAdmin,
  manageableCompanies,
  mode,
}: UserFormClientProps) {
  const router = useRouter();
  const isEdit = mode === "edit" && Boolean(initialUser);
  const isSelf = isEdit && initialUser?.id === currentUserId;
  const isLockedGlobalAdmin =
    isEdit &&
    Boolean(initialUser?.isGlobalAdmin) &&
    (isSelf || (initialUser?.active && activeGlobalAdminCount <= 1));

  // Block 1: Dados do Usuário
  const [name, setName] = useState(initialUser?.name ?? "");
  const [email, setEmail] = useState(initialUser?.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);

  // Block 2: Perfil de Acesso
  const [profileType, setProfileType] = useState<UserAccessProfileType>(
    initialUser?.profileType ?? "department_access",
  );

  // Block 3: Empresas & Departamentos
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<string[]>(
    () => initialUser?.companyAdmins.map((c) => c.companyId) ?? [],
  );
  const [departmentRoles, setDepartmentRoles] = useState<
    Record<string, "admin" | "member">
  >(() => {
    const map: Record<string, "admin" | "member"> = {};
    for (const d of initialUser?.departmentAssignments ?? []) {
      map[d.workspaceId] = d.role;
    }
    return map;
  });
  const [expandedCompanyIds, setExpandedCompanyIds] = useState<
    Record<string, boolean>
  >(() => {
    const map: Record<string, boolean> = {};
    for (const c of manageableCompanies) {
      map[c.id] = manageableCompanies.length <= 4;
    }
    for (const d of initialUser?.departmentAssignments ?? []) {
      map[d.companyId] = true;
    }
    return map;
  });
  const [companySearch, setCompanySearch] = useState("");

  // Save state
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  // Separate Change Password modal on Edit
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [modalPassword, setModalPassword] = useState("");
  const [showModalPassword, setShowModalPassword] = useState(false);
  const [copiedModalPassword, setCopiedModalPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const filteredCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    if (!q) return manageableCompanies;
    return manageableCompanies.filter((c) => {
      const matchCompany =
        c.name.toLowerCase().includes(q) ||
        (c.cnpj ?? "").toLowerCase().includes(q);
      const matchDept = c.departments.some((d) =>
        d.name.toLowerCase().includes(q),
      );
      return matchCompany || matchDept;
    });
  }, [companySearch, manageableCompanies]);

  const toggleCompanyAdminSelection = (companyId: string) => {
    setSelectedCompanyIds((prev) =>
      prev.includes(companyId)
        ? prev.filter((id) => id !== companyId)
        : [...prev, companyId],
    );
  };

  const toggleDepartmentSelection = (workspaceId: string) => {
    setDepartmentRoles((prev) => {
      const next = { ...prev };
      if (next[workspaceId]) {
        delete next[workspaceId];
      } else {
        next[workspaceId] = "member";
      }
      return next;
    });
  };

  const setDepartmentRole = (workspaceId: string, role: "admin" | "member") => {
    setDepartmentRoles((prev) => ({
      ...prev,
      [workspaceId]: role,
    }));
  };

  // Real-time LGPD summary in plain Portuguese
  const liveSummary = useMemo(() => {
    const displayName = name.trim() || "Este usuário";

    if (profileType === "admin_global") {
      return {
        isValid: true,
        restrictionNote:
          "Inclui gestão de empresas, departamentos, usuários, âncoras, chaves de API e padrões globais.",
        text: `${displayName} terá acesso completo como Administrador Geral a todas as empresas e departamentos do sistema.`,
      };
    }

    if (profileType === "company_admin") {
      const selected = manageableCompanies.filter((c) =>
        selectedCompanyIds.includes(c.id),
      );
      if (selected.length === 0) {
        return {
          isValid: false,
          restrictionNote: "Selecione pelo menos uma empresa no Bloco 3.",
          text: `${displayName} ainda não possui nenhuma empresa vinculada.`,
        };
      }
      const names = selected.map((c) => c.name);
      const formatted =
        names.length === 1
          ? names[0]
          : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
      return {
        isValid: true,
        restrictionNote:
          "Não terá acesso a outras empresas fora desta seleção.",
        text: `${displayName} gerenciará todas as operações, departamentos e usuários de: ${formatted}.`,
      };
    }

    // department_access
    const parts: string[] = [];
    for (const company of manageableCompanies) {
      const picked = company.departments
        .filter((d) => Boolean(departmentRoles[d.id]))
        .map(
          (d) =>
            `${d.name} como ${departmentRoles[d.id] === "admin" ? "Gestor" : "Operador"}`,
        );
      if (picked.length > 0) {
        parts.push(`${company.name} (${picked.join(", ")})`);
      }
    }

    if (parts.length === 0) {
      return {
        isValid: false,
        restrictionNote:
          "Marque pelo menos um departamento no Bloco 3 para liberar o acesso.",
        text: `${displayName} ainda não possui nenhum departamento selecionado.`,
      };
    }

    const formatted =
      parts.length === 1
        ? parts[0]
        : `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
    return {
      isValid: true,
      restrictionNote: "Não terá acesso a outros departamentos ou empresas.",
      text: `${displayName} acessará: ${formatted}.`,
    };
  }, [
    departmentRoles,
    manageableCompanies,
    name,
    profileType,
    selectedCompanyIds,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    if (name.trim().length < 2) {
      setFormError("Informe o nome completo do usuário.");
      return;
    }
    if (!email.trim().includes("@")) {
      setFormError("Informe um e-mail válido.");
      return;
    }
    if (!isEdit && password.length < 8) {
      setFormError("A senha inicial deve ter pelo menos 8 caracteres.");
      return;
    }
    if (!liveSummary.isValid) {
      setFormError(liveSummary.restrictionNote);
      return;
    }

    setSaving(true);
    try {
      const departmentAssignments = Object.entries(departmentRoles).map(
        ([workspaceId, role]) => ({ role, workspaceId }),
      );

      const endpoint = isEdit
        ? `/api/users/${encodeURIComponent(initialUser!.id)}`
        : "/api/users";
      const method = isEdit ? "PATCH" : "POST";
      const payload = isEdit
        ? {
            companyIds:
              profileType === "company_admin" ? selectedCompanyIds : [],
            departmentAssignments:
              profileType === "department_access" ? departmentAssignments : [],
            email: email.trim().toLowerCase(),
            name: name.trim(),
            profileType,
          }
        : {
            companyIds:
              profileType === "company_admin" ? selectedCompanyIds : [],
            departmentAssignments:
              profileType === "department_access" ? departmentAssignments : [],
            email: email.trim().toLowerCase(),
            name: name.trim(),
            password,
            profileType,
          };

      const res = await fetch(endpoint, {
        body: JSON.stringify(payload),
        headers: { "content-type": "application/json" },
        method,
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Não foi possível salvar o usuário.");
      }

      setToast({
        message: isEdit
          ? "Permissões e dados atualizados com sucesso."
          : "Usuário criado com sucesso.",
        tone: "success",
      });

      router.push("/settings?section=usuarios");
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro ao salvar o usuário.";
      setFormError(message);
      setToast({ message, tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleResetPasswordFromModal = async () => {
    if (!initialUser || savingPassword) return;
    if (modalPassword.length < 8) {
      setToast({
        message: "A nova senha deve ter pelo menos 8 caracteres.",
        tone: "error",
      });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch(
        `/api/users/${encodeURIComponent(initialUser.id)}/reset-password`,
        {
          body: JSON.stringify({ password: modalPassword }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Não foi possível redefinir a senha.");
      }
      setPasswordModalOpen(false);
      setToast({ message: "Senha redefinida com sucesso.", tone: "success" });
    } catch (err) {
      setToast({
        message:
          err instanceof Error ? err.message : "Erro ao redefinir a senha.",
        tone: "error",
      });
    } finally {
      setSavingPassword(false);
    }
  };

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

      {/* Breadcrumb + Cabeçalho */}
      <div className="space-y-2">
        <nav
          aria-label="Navegação estrutural"
          className="flex items-center gap-1.5 text-xs font-medium text-slate-500"
        >
          <Link className="hover:text-indigo-600" href="/settings">
            Configurações
          </Link>
          <ChevronRight className="size-3.5 text-slate-400" />
          <Link
            className="hover:text-indigo-600"
            href="/settings?section=usuarios"
          >
            Usuários e Perfis
          </Link>
          <ChevronRight className="size-3.5 text-slate-400" />
          <span className="text-slate-800">
            {isEdit ? initialUser?.name : "Novo Usuário"}
          </span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {isEdit ? "Editar Usuário e Perfil" : "Novo Usuário"}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {isEdit
                ? "Ajuste os dados de acesso e o escopo de empresas e departamentos deste colaborador."
                : "Cadastre um colaborador definindo exatamente onde ele poderá atuar."}
            </p>
          </div>
          {isEdit ? (
            <button
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-2xs transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
              onClick={() => {
                setModalPassword(generateStrongPassword());
                setShowModalPassword(true);
                setCopiedModalPassword(false);
                setPasswordModalOpen(true);
              }}
              type="button"
            >
              <KeyRound className="size-4" />
              Alterar senha
            </button>
          ) : null}
        </div>
      </div>

      {formError ? (
        <div
          className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          role="alert"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <span>{formError}</span>
        </div>
      ) : null}

      <form
        className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start"
        onSubmit={handleSubmit}
      >
        <div className="space-y-6">
          {/* BLOCO 1 — Dados do Usuário */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <div className="mb-5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                Bloco 1 de 3
              </span>
              <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                Dados do Usuário
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                  htmlFor="user-name"
                >
                  Nome completo <span className="text-rose-500">*</span>
                </label>
                <input
                  autoFocus={!isEdit}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="user-name"
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Maria Silva"
                  required
                  type="text"
                  value={name}
                />
              </div>

              <div>
                <label
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                  htmlFor="user-email"
                >
                  E-mail de acesso <span className="text-rose-500">*</span>
                </label>
                <input
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="user-email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="maria.silva@empresa.com.br"
                  required
                  type="email"
                  value={email}
                />
              </div>
            </div>

            {!isEdit ? (
              <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4">
                <label
                  className="block text-xs font-semibold text-slate-700"
                  htmlFor="user-password"
                >
                  Senha inicial <span className="text-rose-500">*</span>
                </label>
                <div className="relative max-w-md">
                  <input
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    id="user-password"
                    minLength={8}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setCopiedPassword(false);
                    }}
                    placeholder="Mínimo 8 caracteres"
                    required
                    type={showPassword ? "text" : "password"}
                    value={password}
                  />
                  <button
                    aria-label={
                      showPassword ? "Ocultar senha" : "Mostrar senha"
                    }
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
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    onClick={() => {
                      setPassword(generateStrongPassword());
                      setShowPassword(true);
                      setCopiedPassword(false);
                    }}
                    type="button"
                  >
                    <RefreshCw className="size-3.5" />
                    Gerar senha forte
                  </button>
                  <button
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    disabled={!password}
                    onClick={() => {
                      void navigator.clipboard.writeText(password);
                      setCopiedPassword(true);
                    }}
                    type="button"
                  >
                    <Copy className="size-3.5" />
                    {copiedPassword ? "Copiada!" : "Copiar"}
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          {/* BLOCO 2 — Perfil de Acesso (3 cartões clicáveis) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <div className="mb-5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                Bloco 2 de 3
              </span>
              <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                Perfil de Acesso
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Escolha o nível de responsabilidade desta conta.
              </p>
            </div>

            {isLockedGlobalAdmin ? (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                <Info className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <span>
                  {isSelf
                    ? "Você não pode remover o seu próprio perfil de Administrador Geral."
                    : "Este é o último Administrador Geral ativo do sistema e não pode ser rebaixado."}
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* Cartão 1: Administrador Geral */}
              {isGlobalAdmin ? (
                <button
                  className={`flex flex-col items-start rounded-2xl border p-4 text-left transition ${
                    profileType === "admin_global"
                      ? "border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20"
                      : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                  }`}
                  onClick={() => setProfileType("admin_global")}
                  type="button"
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
                      <ShieldCheck className="size-5" />
                    </span>
                    {profileType === "admin_global" ? (
                      <span className="flex size-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                        <Check className="size-3" />
                      </span>
                    ) : null}
                  </div>
                  <span className="mt-3 text-sm font-bold text-slate-900">
                    Administrador Geral
                  </span>
                  <span className="mt-1 text-xs leading-5 text-slate-600">
                    Acesso completo a todas as empresas, departamentos, usuários
                    e configurações do sistema.
                  </span>
                </button>
              ) : null}

              {/* Cartão 2: Administrador de Empresa */}
              <button
                className={`flex flex-col items-start rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  profileType === "company_admin"
                    ? "border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                }`}
                disabled={isLockedGlobalAdmin}
                onClick={() => setProfileType("company_admin")}
                type="button"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
                    <Building2 className="size-5" />
                  </span>
                  {profileType === "company_admin" ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                      <Check className="size-3" />
                    </span>
                  ) : null}
                </div>
                <span className="mt-3 text-sm font-bold text-slate-900">
                  Administrador de Empresa
                </span>
                <span className="mt-1 text-xs leading-5 text-slate-600">
                  Gerencia todas as operações, departamentos e usuários das
                  empresas selecionadas.
                </span>
              </button>

              {/* Cartão 3: Acesso por Departamento */}
              <button
                className={`flex flex-col items-start rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  profileType === "department_access"
                    ? "border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-500/20"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                }`}
                disabled={isLockedGlobalAdmin}
                onClick={() => setProfileType("department_access")}
                type="button"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                    <FolderKanban className="size-5" />
                  </span>
                  {profileType === "department_access" ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-indigo-600 text-white">
                      <Check className="size-3" />
                    </span>
                  ) : null}
                </div>
                <span className="mt-3 text-sm font-bold text-slate-900">
                  Acesso por Departamento
                </span>
                <span className="mt-1 text-xs leading-5 text-slate-600">
                  Acesso restrito apenas aos departamentos escolhidos em cada
                  empresa (ideal para RH, Educacional e áreas específicas).
                </span>
              </button>
            </div>
          </section>

          {/* BLOCO 3 — Onde este usuário pode atuar */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs">
            <div className="mb-5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                Bloco 3 de 3
              </span>
              <h2 className="mt-0.5 text-lg font-bold text-slate-900">
                Onde este usuário pode atuar
              </h2>
            </div>

            {profileType === "admin_global" ? (
              <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-indigo-600" />
                <div>
                  <p className="text-sm font-semibold text-indigo-950">
                    Acesso automático a todas as empresas e departamentos
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-indigo-800/90">
                    Este perfil possui acesso irrestrito a todas as empresas e
                    departamentos atuais e futuros, sem necessidade de seleção
                    manual.
                  </p>
                </div>
              </div>
            ) : profileType === "company_admin" ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Marque as empresas que este administrador poderá gerenciar por
                  completo:
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {manageableCompanies.map((company) => {
                    const checked = selectedCompanyIds.includes(company.id);
                    const cnpjFormatted = formatCnpjDisplay(company.cnpj);
                    return (
                      <label
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                          checked
                            ? "border-indigo-400 bg-indigo-50/60"
                            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                        }`}
                        key={company.id}
                      >
                        <input
                          checked={checked}
                          className="mt-0.5 size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          onChange={() =>
                            toggleCompanyAdminSelection(company.id)
                          }
                          type="checkbox"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {company.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {cnpjFormatted
                              ? `CNPJ ${cnpjFormatted}`
                              : `${company.departments.length} ${
                                  company.departments.length === 1
                                    ? "departamento"
                                    : "departamentos"
                                }`}
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-600">
                  <strong>Operador</strong>: envia e acompanha envelopes.{" "}
                  <strong>Gestor</strong>: também gerencia lotes, reenvios e
                  modelos do departamento.
                </div>

                {manageableCompanies.length > 3 ? (
                  <div className="relative max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <input
                      className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      onChange={(e) => setCompanySearch(e.target.value)}
                      placeholder="Filtrar empresa ou departamento..."
                      type="text"
                      value={companySearch}
                    />
                  </div>
                ) : null}

                <div className="space-y-3">
                  {filteredCompanies.map((company) => {
                    const isExpanded = Boolean(expandedCompanyIds[company.id]);
                    const selectedCount = company.departments.filter((d) =>
                      Boolean(departmentRoles[d.id]),
                    ).length;

                    return (
                      <div
                        className="overflow-hidden rounded-xl border border-slate-200"
                        key={company.id}
                      >
                        <button
                          className="flex w-full items-center justify-between gap-3 bg-slate-50/80 px-4 py-3 text-left transition hover:bg-slate-100/80"
                          onClick={() =>
                            setExpandedCompanyIds((prev) => ({
                              ...prev,
                              [company.id]: !prev[company.id],
                            }))
                          }
                          type="button"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {isExpanded ? (
                              <ChevronDown className="size-4 shrink-0 text-slate-500" />
                            ) : (
                              <ChevronRight className="size-4 shrink-0 text-slate-500" />
                            )}
                            <Building2 className="size-4 shrink-0 text-indigo-600" />
                            <span className="truncate text-sm font-bold text-slate-900">
                              {company.name}
                            </span>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              selectedCount > 0
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-slate-200/80 text-slate-600"
                            }`}
                          >
                            {selectedCount > 0
                              ? `${selectedCount} selecionado${selectedCount > 1 ? "s" : ""}`
                              : `${company.departments.length} dept.`}
                          </span>
                        </button>

                        {isExpanded ? (
                          <div className="divide-y divide-slate-100 bg-white">
                            {company.departments.length === 0 ? (
                              <p className="px-4 py-3 text-xs italic text-slate-500">
                                Nenhum departamento ativo cadastrado nesta
                                empresa.
                              </p>
                            ) : (
                              company.departments.map((dept) => {
                                const currentRole = departmentRoles[dept.id];
                                const isChecked = Boolean(currentRole);

                                return (
                                  <div
                                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition ${
                                      isChecked
                                        ? "bg-indigo-50/35"
                                        : "hover:bg-slate-50/70"
                                    }`}
                                    key={dept.id}
                                  >
                                    <label className="flex cursor-pointer items-center gap-3">
                                      <input
                                        checked={isChecked}
                                        className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                        onChange={() =>
                                          toggleDepartmentSelection(dept.id)
                                        }
                                        type="checkbox"
                                      />
                                      <span className="text-sm font-medium text-slate-800">
                                        {dept.name}
                                      </span>
                                    </label>

                                    {isChecked ? (
                                      <div
                                        aria-label={`Função em ${dept.name}`}
                                        className="inline-flex rounded-full border border-slate-200 bg-white p-0.5 shadow-2xs"
                                        role="group"
                                      >
                                        <button
                                          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                            currentRole === "member"
                                              ? "bg-indigo-600 text-white"
                                              : "text-slate-600 hover:text-slate-900"
                                          }`}
                                          onClick={() =>
                                            setDepartmentRole(dept.id, "member")
                                          }
                                          title="Envia e acompanha envelopes deste departamento"
                                          type="button"
                                        >
                                          Operador
                                        </button>
                                        <button
                                          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                            currentRole === "admin"
                                              ? "bg-amber-500 text-white"
                                              : "text-slate-600 hover:text-slate-900"
                                          }`}
                                          onClick={() =>
                                            setDepartmentRole(dept.id, "admin")
                                          }
                                          title="Também gerencia lotes, reenvios e modelos do departamento"
                                          type="button"
                                        >
                                          Gestor
                                        </button>
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Coluna Lateral: Resumo em Tempo Real (Proteção LGPD) */}
        <aside className="lg:sticky lg:top-24">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="size-4 text-indigo-600" />
              <span>Resumo em tempo real</span>
            </div>

            <div
              className={`mt-3 rounded-xl border p-3.5 text-sm leading-6 ${
                liveSummary.isValid
                  ? "border-emerald-200 bg-emerald-50/60 text-slate-800"
                  : "border-amber-200 bg-amber-50/70 text-amber-950"
              }`}
            >
              <p className="font-medium">{liveSummary.text}</p>
              <p className="mt-1.5 text-xs text-slate-600">
                {liveSummary.restrictionNote}
              </p>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={saving}
                type="submit"
              >
                {saving
                  ? "Salvando..."
                  : isEdit
                    ? "Salvar alterações"
                    : "Cadastrar usuário"}
              </button>
              <Link
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                href="/settings?section=usuarios"
              >
                Cancelar
              </Link>
            </div>
          </div>
        </aside>
      </form>

      {/* Modal Alterar Senha (na Edição) */}
      {passwordModalOpen && initialUser ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingPassword) {
              setPasswordModalOpen(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Alterar senha
                </h3>
                <p className="mt-1 text-sm text-slate-600">
                  Defina uma nova senha de acesso para{" "}
                  <strong>{initialUser.name}</strong>.
                </p>
              </div>
              <button
                aria-label="Fechar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                disabled={savingPassword}
                onClick={() => setPasswordModalOpen(false)}
                type="button"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <label
                className="block text-xs font-semibold text-slate-700"
                htmlFor="edit-modal-password"
              >
                Nova senha (mínimo 8 caracteres)
              </label>
              <div className="relative">
                <input
                  autoFocus
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-10 font-mono text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="edit-modal-password"
                  onChange={(e) => {
                    setModalPassword(e.target.value);
                    setCopiedModalPassword(false);
                  }}
                  type={showModalPassword ? "text" : "password"}
                  value={modalPassword}
                />
                <button
                  aria-label={
                    showModalPassword ? "Ocultar senha" : "Mostrar senha"
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  onClick={() => setShowModalPassword((v) => !v)}
                  type="button"
                >
                  {showModalPassword ? (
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
                    setModalPassword(generateStrongPassword());
                    setShowModalPassword(true);
                    setCopiedModalPassword(false);
                  }}
                  type="button"
                >
                  <RefreshCw className="size-3.5" />
                  Gerar senha forte
                </button>
                <button
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  onClick={() => {
                    void navigator.clipboard.writeText(modalPassword);
                    setCopiedModalPassword(true);
                  }}
                  type="button"
                >
                  <Copy className="size-3.5" />
                  {copiedModalPassword ? "Copiada!" : "Copiar senha"}
                </button>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                disabled={savingPassword}
                onClick={() => setPasswordModalOpen(false)}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                disabled={savingPassword}
                onClick={() => void handleResetPasswordFromModal()}
                type="button"
              >
                {savingPassword ? "Salvando..." : "Salvar nova senha"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
