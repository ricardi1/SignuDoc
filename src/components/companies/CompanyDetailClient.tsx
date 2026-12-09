"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  FolderKanban,
  Mail,
  Pencil,
  Plus,
  Power,
  Send,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type {
  CompanyDepartmentRecord,
  CompanyRecord,
} from "@/lib/companies";

function formatCnpjInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

const DEPT_CHIPS = ["RH", "Educacional", "Financeiro", "Jurídico", "Compras"];

type CompanyDetailClientProps = {
  backHref?: string;
  canDeactivate?: boolean;
  currentUserEmail?: string;
  initialCompany: CompanyRecord;
  initialDepartments: CompanyDepartmentRecord[];
};

export function CompanyDetailClient({
  backHref = "/settings?section=empresas",
  canDeactivate = true,
  currentUserEmail = "",
  initialCompany,
  initialDepartments,
}: CompanyDetailClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"dados" | "departamentos">(
    "dados",
  );
  const [company, setCompany] = useState<CompanyRecord>(initialCompany);
  const [departments, setDepartments] =
    useState<CompanyDepartmentRecord[]>(initialDepartments);

  // Form Dados da Empresa
  const [name, setName] = useState(initialCompany.name);
  const [cnpj, setCnpj] = useState(
    initialCompany.cnpj ? formatCnpjInput(initialCompany.cnpj) : "",
  );
  const [externalCode, setExternalCode] = useState(
    initialCompany.externalCode ?? "",
  );
  const [senderName, setSenderName] = useState(
    initialCompany.senderName ?? "",
  );
  const [senderEmail, setSenderEmail] = useState(
    initialCompany.senderEmail ?? "",
  );
  const [replyToEmail, setReplyToEmail] = useState(
    initialCompany.replyToEmail ?? "",
  );
  const [testEmailTo, setTestEmailTo] = useState(currentUserEmail);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);
  const [logoUrl, setLogoUrl] = useState(initialCompany.logoUrl ?? "");
  const [savingCompany, setSavingCompany] = useState(false);
  const [confirmToggleOpen, setConfirmToggleOpen] = useState(false);
  const [togglingCompany, setTogglingCompany] = useState(false);

  // Departamentos
  const [newDeptName, setNewDeptName] = useState("");
  const [creatingDept, setCreatingDept] = useState(false);
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [editingDeptName, setEditingDeptName] = useState("");
  const [busyDeptId, setBusyDeptId] = useState<string | null>(null);
  const [defaultsModalDept, setDefaultsModalDept] =
    useState<CompanyDepartmentRecord | null>(null);
  const [defaultExpDays, setDefaultExpDays] = useState<string>("");
  const [defaultRemInterval, setDefaultRemInterval] = useState<string>("0");
  const [defaultMaxRem, setDefaultMaxRem] = useState<string>("3");
  const [savingDefaults, setSavingDefaults] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const showToast = (tone: "error" | "success", message: string) => {
    setToast({ message, tone });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmToggleOpen && !togglingCompany) {
        setConfirmToggleOpen(false);
      } else if (defaultsModalDept && !savingDefaults) {
        setDefaultsModalDept(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmToggleOpen, togglingCompany, defaultsModalDept, savingDefaults]);

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 800 * 1024) {
      showToast("error", "A imagem do logotipo deve ter no máximo 800 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCompany) return;

    const cnpjDigits = cnpj.replace(/\D/g, "");
    if (cnpjDigits.length > 0 && cnpjDigits.length !== 14) {
      showToast(
        "error",
        "Informe um CNPJ válido com 14 dígitos ou deixe em branco.",
      );
      return;
    }

    setSavingCompany(true);
    try {
      const nextLogoUrl = logoUrl.trim() || null;
      const currentLogoUrl = (company.logoUrl ?? "").trim() || null;
      const payload: Record<string, unknown> = {
        cnpj: cnpjDigits || null,
        externalCode: externalCode.trim() || null,
        name: name.trim(),
        replyToEmail: replyToEmail.trim() || null,
        senderEmail: senderEmail.trim() || null,
        senderName: senderName.trim() || null,
      };
      if (nextLogoUrl !== currentLogoUrl) {
        payload.logoUrl = nextLogoUrl;
      }

      const res = await fetch(`/api/companies/${encodeURIComponent(company.id)}`, {
        body: JSON.stringify(payload),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      });
      const json = (await res.json().catch(() => ({}))) as {
        company?: CompanyRecord;
        error?: string;
      };
      if (!res.ok || !json.company) {
        throw new Error(json.error ?? "Não foi possível salvar as alterações.");
      }

      setCompany(json.company);
      setLogoUrl(json.company.logoUrl ?? "");
      setSenderEmail(json.company.senderEmail ?? "");
      setReplyToEmail(json.company.replyToEmail ?? "");
      showToast("success", "Empresa salva com sucesso.");
      router.refresh();
    } catch (err) {
      showToast(
        "error",
        err instanceof Error
          ? err.message
          : "Não foi possível salvar as alterações.",
      );
    } finally {
      setSavingCompany(false);
    }
  };

  const handleTestEmail = async () => {
    if (testingEmail) return;
    setTestingEmail(true);
    setTestEmailResult(null);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/test-email`,
        {
          body: JSON.stringify({
            replyToEmail: replyToEmail.trim() || null,
            senderEmail: senderEmail.trim() || null,
            to: testEmailTo.trim() || undefined,
          }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        ok?: boolean;
        sender?: string;
        to?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(
          json.error ?? "Não foi possível enviar o e-mail de teste.",
        );
      }
      setTestEmailResult({
        message: `E-mail de teste enviado para ${json.to ?? testEmailTo} usando ${json.sender ?? "o remetente configurado"}.`,
        tone: "success",
      });
    } catch (err) {
      setTestEmailResult({
        message:
          err instanceof Error
            ? err.message
            : "Não foi possível enviar o e-mail de teste.",
        tone: "error",
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleToggleCompanyActive = async () => {
    if (togglingCompany) return;
    setTogglingCompany(true);
    try {
      const nextActive = !company.active;
      const res = await fetch(`/api/companies/${encodeURIComponent(company.id)}`, {
        body: JSON.stringify({ active: nextActive }),
        headers: { "content-type": "application/json" },
        method: "PATCH",
      });
      const json = (await res.json()) as {
        company?: CompanyRecord;
        error?: string;
      };
      if (!res.ok || !json.company) {
        throw new Error(json.error ?? "Não foi possível alterar o status.");
      }
      setCompany(json.company);
      setConfirmToggleOpen(false);
      showToast(
        "success",
        nextActive ? "Empresa reativada com sucesso." : "Empresa desativada.",
      );
      router.refresh();
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erro ao alterar status.",
      );
    } finally {
      setTogglingCompany(false);
    }
  };

  const handleCreateDepartment = async (overrideName?: string) => {
    const targetName = (overrideName ?? newDeptName).trim();
    if (!targetName || creatingDept) return;

    setCreatingDept(true);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/departments`,
        {
          body: JSON.stringify({ name: targetName }),
          headers: { "content-type": "application/json" },
          method: "POST",
        },
      );
      const json = (await res.json()) as {
        department?: CompanyDepartmentRecord;
        error?: string;
      };
      if (!res.ok || !json.department) {
        throw new Error(
          json.error ?? "Não foi possível adicionar o departamento.",
        );
      }

      setDepartments((prev) => [...prev, json.department!]);
      setNewDeptName("");
      showToast(
        "success",
        `Departamento "${json.department.name}" adicionado.`,
      );
      router.refresh();
    } catch (err) {
      showToast(
        "error",
        err instanceof Error
          ? err.message
          : "Não foi possível adicionar o departamento.",
      );
    } finally {
      setCreatingDept(false);
    }
  };

  const handleRenameDepartment = async (deptId: string) => {
    const clean = editingDeptName.trim();
    if (!clean || busyDeptId) return;
    setBusyDeptId(deptId);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/departments/${encodeURIComponent(deptId)}`,
        {
          body: JSON.stringify({ name: clean }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const json = (await res.json()) as {
        department?: CompanyDepartmentRecord;
        error?: string;
      };
      if (!res.ok || !json.department) {
        throw new Error(json.error ?? "Não foi possível renomear o departamento.");
      }

      setDepartments((prev) =>
        prev.map((d) => (d.id === deptId ? json.department! : d)),
      );
      setEditingDeptId(null);
      setEditingDeptName("");
      showToast(
        "success",
        `Departamento renomeado para "${json.department.name}".`,
      );
      router.refresh();
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erro ao renomear departamento.",
      );
    } finally {
      setBusyDeptId(null);
    }
  };

  const handleToggleDepartment = async (dept: CompanyDepartmentRecord) => {
    if (busyDeptId) return;
    setBusyDeptId(dept.id);
    try {
      const nextActive = !dept.active;
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/departments/${encodeURIComponent(dept.id)}`,
        {
          body: JSON.stringify({ active: nextActive }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const json = (await res.json()) as {
        department?: CompanyDepartmentRecord;
        error?: string;
      };
      if (!res.ok || !json.department) {
        throw new Error(json.error ?? "Não foi possível alterar o status.");
      }

      setDepartments((prev) =>
        prev.map((d) => (d.id === dept.id ? json.department! : d)),
      );
      showToast(
        "success",
        nextActive
          ? `Departamento "${dept.name}" reativado.`
          : `Departamento "${dept.name}" desativado.`,
      );
      router.refresh();
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erro ao alterar status.",
      );
    } finally {
      setBusyDeptId(null);
    }
  };

  const handleOpenDeptDefaults = (dept: CompanyDepartmentRecord) => {
    setDefaultsModalDept(dept);
    setDefaultExpDays(
      dept.defaultExpirationDays !== null
        ? String(dept.defaultExpirationDays)
        : "",
    );
    setDefaultRemInterval(String(dept.defaultReminderIntervalDays ?? 0));
    setDefaultMaxRem(String(dept.defaultMaxReminders ?? 3));
  };

  const handleSaveDeptDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!defaultsModalDept || savingDefaults) return;
    setSavingDefaults(true);
    try {
      const res = await fetch(
        `/api/companies/${encodeURIComponent(company.id)}/departments/${encodeURIComponent(defaultsModalDept.id)}`,
        {
          body: JSON.stringify({
            defaultExpirationDays: defaultExpDays ? Number(defaultExpDays) : null,
            defaultMaxReminders: Number(defaultMaxRem) || 3,
            defaultReminderIntervalDays: Number(defaultRemInterval) || 0,
          }),
          headers: { "content-type": "application/json" },
          method: "PATCH",
        },
      );
      const json = (await res.json()) as {
        department?: CompanyDepartmentRecord;
        error?: string;
      };
      if (!res.ok || !json.department) {
        throw new Error(json.error ?? "Não foi possível salvar os padrões.");
      }
      setDepartments((prev) =>
        prev.map((d) => (d.id === defaultsModalDept.id ? json.department! : d)),
      );
      setDefaultsModalDept(null);
      showToast(
        "success",
        `Padrões de prazo e lembretes salvos para "${json.department.name}".`,
      );
      router.refresh();
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Erro ao salvar padrões.",
      );
    } finally {
      setSavingDefaults(false);
    }
  };

  const previewCnpj = cnpj.replace(/\D/g, "").length === 14 ? cnpj : null;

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

      {/* Breadcrumb + Título */}
      <div className="space-y-2">
        <nav
          aria-label="Navegação estrutural"
          className="flex items-center gap-1.5 text-xs font-medium text-slate-500"
        >
          <Link className="hover:text-indigo-600" href="/settings">
            Configurações
          </Link>
          <ChevronRight className="size-3.5 text-slate-400" />
          <Link className="hover:text-indigo-600" href={backHref}>
            Empresas
          </Link>
          <ChevronRight className="size-3.5 text-slate-400" />
          <span className="text-slate-800">{company.name}</span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {company.name}
            </h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                company.active
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-200 text-slate-700"
              }`}
            >
              {company.active ? "Ativa" : "Inativa"}
            </span>
          </div>
        </div>
      </div>

      {/* Exatamente 2 Abas Claras (sem usuários) */}
      <div className="flex gap-2 border-b border-slate-200">
        <button
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === "dados"
              ? "border-indigo-600 text-indigo-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
          onClick={() => setActiveTab("dados")}
          type="button"
        >
          Dados da Empresa
        </button>
        <button
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            activeTab === "departamentos"
              ? "border-indigo-600 text-indigo-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
          onClick={() => setActiveTab("departamentos")}
          type="button"
        >
          <FolderKanban className="size-4" />
          Departamentos ({departments.length})
        </button>
      </div>

      {/* ABA 1: DADOS DA EMPRESA */}
      {activeTab === "dados" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xs lg:col-span-2"
            onSubmit={(e) => void handleSaveCompany(e)}
          >
            <div>
              <label
                className="mb-1 block text-xs font-semibold text-slate-700"
                htmlFor="edit-company-name"
              >
                Nome da Empresa *
              </label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                id="edit-company-name"
                onChange={(e) => setName(e.target.value)}
                required
                type="text"
                value={name}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="edit-company-cnpj"
                >
                  CNPJ{" "}
                  <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="edit-company-cnpj"
                  inputMode="numeric"
                  maxLength={18}
                  onChange={(e) => setCnpj(formatCnpjInput(e.target.value))}
                  placeholder="00.000.000/0001-00"
                  type="text"
                  value={cnpj}
                />
              </div>

              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="edit-company-rm"
                >
                  Código Externo / Coligada RM{" "}
                  <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="edit-company-rm"
                  onChange={(e) => setExternalCode(e.target.value)}
                  placeholder="Ex.: 1"
                  type="text"
                  value={externalCode}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Usado para integrar com o TOTVS RM
                </p>
              </div>
            </div>

            <div>
              <label
                className="mb-1 block text-xs font-semibold text-slate-700"
                htmlFor="edit-company-sender"
              >
                Nome do Remetente nos E-mails{" "}
                <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                id="edit-company-sender"
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Se vazio, usa o nome da empresa"
                type="text"
                value={senderName}
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Se vazio, usa o nome da empresa
              </p>
            </div>

            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center gap-2">
                <Mail className="size-4 text-indigo-600" />
                <div>
                  <h3 className="text-xs font-semibold text-slate-800">
                    Configuração de E-mail (Microsoft 365)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Defina a caixa de correio compartilhada usada nos envios desta empresa.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    className="mb-1 block text-xs font-semibold text-slate-700"
                    htmlFor="edit-company-sender-email"
                  >
                    E-mail remetente{" "}
                    <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    id="edit-company-sender-email"
                    onChange={(e) => setSenderEmail(e.target.value)}
                    placeholder="assinatura@empresa.com.br"
                    type="email"
                    value={senderEmail}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Se vazio, será usado o remetente padrão do sistema. A caixa compartilhada deve estar incluída no grupo autorizado no Exchange Online.
                  </p>
                </div>

                <div>
                  <label
                    className="mb-1 block text-xs font-semibold text-slate-700"
                    htmlFor="edit-company-reply-to-email"
                  >
                    E-mail de resposta (Reply-To){" "}
                    <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    id="edit-company-reply-to-email"
                    onChange={(e) => setReplyToEmail(e.target.value)}
                    placeholder="rh@empresa.com.br"
                    type="email"
                    value={replyToEmail}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Endereço que receberá as respostas dos signatários.
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-200/80 pt-3">
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="test-company-email-to"
                >
                  Testar envio de e-mail
                </label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    id="test-company-email-to"
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    placeholder="Destinatário do teste (padrão: seu e-mail)"
                    type="email"
                    value={testEmailTo}
                  />
                  <button
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 shadow-2xs transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={testingEmail}
                    onClick={() => void handleTestEmail()}
                    type="button"
                  >
                    <Send className="size-3.5" />
                    {testingEmail ? "Enviando teste..." : "Testar envio"}
                  </button>
                </div>
                {testEmailResult ? (
                  <div
                    className={`mt-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                      testEmailResult.tone === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                    }`}
                  >
                    {testEmailResult.tone === "success" ? (
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    )}
                    <span>{testEmailResult.message}</span>
                  </div>
                ) : null}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Logotipo{" "}
                <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex-1 space-y-2">
                  <input
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="Cole a URL da imagem (https://...) ou envie um arquivo"
                    type="text"
                    value={logoUrl}
                  />
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="size-3.5" />
                      Enviar imagem
                      <input
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={handleLogoFileChange}
                        type="file"
                      />
                    </label>
                    {logoUrl ? (
                      <button
                        className="text-xs font-medium text-rose-600 hover:underline"
                        onClick={() => setLogoUrl("")}
                        type="button"
                      >
                        Remover logo
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
                  {logoUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      alt="Prévia do logotipo"
                      className="max-h-12 max-w-full object-contain"
                      src={logoUrl}
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">Sem logo</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-4">
              <button
                className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                disabled={savingCompany}
                type="submit"
              >
                {savingCompany ? "Salvando..." : "Salvar alterações"}
              </button>
            </div>
          </form>

          {/* Coluna lateral: Prévia do Certificado + Zona discreta de status */}
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <FileCheck2 className="size-4 text-indigo-600" />
                Prévia no Certificado de Conclusão
              </div>
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-xs text-slate-800 space-y-1">
                <p className="text-sm font-bold text-slate-900">
                  Certificado de Conclusão SignuDoc
                </p>
                <p>
                  <span className="text-slate-500">Empresa:</span>{" "}
                  <strong>{name.trim() || company.name}</strong>
                </p>
                {previewCnpj ? (
                  <p>
                    <span className="text-slate-500">CNPJ:</span>{" "}
                    <span className="font-mono">{previewCnpj}</span>
                  </p>
                ) : null}
                <p className="pt-1 text-[11px] text-slate-400">
                  ID do envelope: env_••••••••
                </p>
              </div>
            </div>

            {canDeactivate ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Status da empresa
                </p>
                <p className="mt-1.5 text-xs text-slate-600">
                  {company.active
                    ? "Desativar a empresa pausa novos envios mantendo o histórico e os certificados preservados."
                    : "Esta empresa está inativa. Você pode reativá-la a qualquer momento."}
                </p>
                <button
                  className={`mt-3 inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                    company.active
                      ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  }`}
                  onClick={() => setConfirmToggleOpen(true)}
                  type="button"
                >
                  <Power className="size-3.5" />
                  {company.active ? "Desativar empresa" : "Reativar empresa"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ABA 2: DEPARTAMENTOS */}
      {activeTab === "departamentos" ? (
        <div className="space-y-5">
          {/* Criação rápida */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Novo Departamento
            </h2>
            <form
              className="flex flex-col gap-2.5 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateDepartment();
              }}
            >
              <input
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                onChange={(e) => setNewDeptName(e.target.value)}
                placeholder="Nome do departamento (ex.: Recursos Humanos)"
                type="text"
                value={newDeptName}
              />
              <button
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                disabled={creatingDept || newDeptName.trim().length < 2}
                type="submit"
              >
                <Plus className="size-4" />
                {creatingDept ? "Adicionando..." : "Novo Departamento"}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs text-slate-500">Sugestões rápidas:</span>
              {DEPT_CHIPS.map((chip) => {
                const exists = departments.some(
                  (d) => d.name.trim().toLowerCase() === chip.toLowerCase(),
                );
                return (
                  <button
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-40"
                    disabled={creatingDept || exists}
                    key={chip}
                    onClick={() => void handleCreateDepartment(chip)}
                    type="button"
                  >
                    + {chip}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lista de Departamentos */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Nome do Departamento</th>
                  <th className="px-4 py-3">Envelopes</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {departments.length === 0 ? (
                  <tr>
                    <td
                      className="px-4 py-8 text-center text-sm text-slate-500"
                      colSpan={4}
                    >
                      Nenhum departamento cadastrado nesta empresa ainda. Use os
                      botões acima para adicionar o primeiro.
                    </td>
                  </tr>
                ) : (
                  departments.map((dept) => {
                    const isEditing = editingDeptId === dept.id;
                    const isBusy = busyDeptId === dept.id;
                    return (
                      <tr className="hover:bg-slate-50/70" key={dept.id}>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {isEditing ? (
                            <form
                              className="flex items-center gap-2"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleRenameDepartment(dept.id);
                              }}
                            >
                              <input
                                autoFocus
                                className="rounded-lg border border-indigo-400 px-2.5 py-1 text-sm text-slate-900 focus:outline-none"
                                onChange={(e) =>
                                  setEditingDeptName(e.target.value)
                                }
                                type="text"
                                value={editingDeptName}
                              />
                              <button
                                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                disabled={isBusy}
                                type="submit"
                              >
                                {isBusy ? "Salvando..." : "Salvar"}
                              </button>
                              <button
                                className="text-xs text-slate-500 hover:text-slate-800"
                                onClick={() => setEditingDeptId(null)}
                                type="button"
                              >
                                Cancelar
                              </button>
                            </form>
                          ) : (
                            dept.name
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {dept.envelopeCount}{" "}
                          {dept.envelopeCount === 1 ? "envelope" : "envelopes"}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              dept.active
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {dept.active ? "Ativo" : "Inativo"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              disabled={isBusy}
                              onClick={() => handleOpenDeptDefaults(dept)}
                              title="Configurar prazo de expiração e lembretes automáticos padrão"
                              type="button"
                            >
                              Padrões
                            </button>
                            <button
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingDeptId(dept.id);
                                setEditingDeptName(dept.name);
                              }}
                              type="button"
                            >
                              <Pencil className="size-3" />
                              Renomear
                            </button>
                            <button
                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                dept.active
                                  ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              }`}
                              disabled={isBusy}
                              onClick={() => void handleToggleDepartment(dept)}
                              type="button"
                            >
                              {dept.active ? "Desativar" : "Reativar"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Modal Padrões de Expiração e Lembretes do Departamento */}
      {defaultsModalDept ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
            onSubmit={handleSaveDeptDefaults}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Padrões — {defaultsModalDept.name}
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Novos envelopes criados neste departamento herdam estes padrões
                automaticamente quando nenhum prazo for informado.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="dept-default-exp"
                >
                  Prazo de expiração padrão
                </label>
                <select
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
                  id="dept-default-exp"
                  onChange={(e) => setDefaultExpDays(e.target.value)}
                  value={defaultExpDays}
                >
                  <option value="">Sem expiração automática</option>
                  <option value="7">7 dias após o envio</option>
                  <option value="15">15 dias após o envio</option>
                  <option value="30">30 dias após o envio</option>
                  <option value="60">60 dias após o envio</option>
                </select>
              </div>

              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="dept-default-rem"
                >
                  Lembrete automático
                </label>
                <select
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
                  id="dept-default-rem"
                  onChange={(e) => setDefaultRemInterval(e.target.value)}
                  value={defaultRemInterval}
                >
                  <option value="0">Desligado</option>
                  <option value="2">A cada 2 dias</option>
                  <option value="3">A cada 3 dias</option>
                  <option value="5">A cada 5 dias</option>
                  <option value="7">A cada 7 dias</option>
                </select>
              </div>

              {Number(defaultRemInterval) > 0 ? (
                <div>
                  <label
                    className="mb-1 block text-xs font-semibold text-slate-700"
                    htmlFor="dept-default-max-rem"
                  >
                    Máximo de lembretes por envelope
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    id="dept-default-max-rem"
                    max={20}
                    min={1}
                    onChange={(e) => setDefaultMaxRem(e.target.value)}
                    type="number"
                    value={defaultMaxRem}
                  />
                </div>
              ) : null}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                disabled={savingDefaults}
                onClick={() => setDefaultsModalDept(null)}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                disabled={savingDefaults}
                type="submit"
              >
                {savingDefaults ? "Salvando..." : "Salvar padrões"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Modal de confirmação Desativar / Reativar Empresa */}
      {confirmToggleOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {company.active
                    ? `Desativar "${company.name}"?`
                    : `Reativar "${company.name}"?`}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {company.active
                    ? "Os envelopes e certificados já emitidos continuam preservados para consulta e verificação."
                    : "A empresa voltará a ficar disponível para novos envios e seleção no topo do painel."}
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                disabled={togglingCompany}
                onClick={() => setConfirmToggleOpen(false)}
                type="button"
              >
                Cancelar
              </button>
              <button
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  company.active
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
                disabled={togglingCompany}
                onClick={() => void handleToggleCompanyActive()}
                type="button"
              >
                {togglingCompany
                  ? "Processando..."
                  : company.active
                    ? "Sim, desativar"
                    : "Sim, reativar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
