"use client";

import {
  Building2,
  CheckCircle2,
  FolderKanban,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CompanyWithStats } from "@/lib/companies";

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

function getCompanyInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "EM";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

const INITIAL_DEPT_SUGGESTIONS = ["Educacional", "RH", "Financeiro", "Jurídico"];

type CompaniesListClientProps = {
  initialCompanies: CompanyWithStats[];
  isGlobalAdmin: boolean;
};

export function CompaniesListClient({
  initialCompanies,
  isGlobalAdmin,
}: CompaniesListClientProps) {
  const router = useRouter();
  const [companies, setCompanies] =
    useState<CompanyWithStats[]>(initialCompanies);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);

  const [name, setName] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [externalCode, setExternalCode] = useState("");
  const [senderName, setSenderName] = useState("");
  const [senderEmail, setSenderEmail] = useState("");
  const [replyToEmail, setReplyToEmail] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [selectedDepts, setSelectedDepts] = useState<string[]>([
    "Educacional",
    "RH",
  ]);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!modalOpen) return;
    setTimeout(() => nameInputRef.current?.focus(), 40);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen, saving]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return companies;
    const digits = q.replace(/\D/g, "");
    return companies.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.externalCode && c.externalCode.toLowerCase().includes(q)) {
        return true;
      }
      if (digits && c.cnpj && c.cnpj.replace(/\D/g, "").includes(digits)) {
        return true;
      }
      return false;
    });
  }, [companies, search]);

  const resetModal = () => {
    setName("");
    setCnpj("");
    setExternalCode("");
    setSenderName("");
    setSenderEmail("");
    setReplyToEmail("");
    setLogoUrl("");
    setSelectedDepts(["Educacional", "RH"]);
    setFormError(null);
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 800 * 1024) {
      setFormError("A imagem do logotipo deve ter no máximo 800 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogoUrl(reader.result);
        setFormError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleInitialDept = (dept: string) => {
    setSelectedDepts((prev) =>
      prev.includes(dept) ? prev.filter((d) => d !== dept) : [...prev, dept],
    );
  };

  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cnpjDigits = cnpj.replace(/\D/g, "");
    if (cnpjDigits.length > 0 && cnpjDigits.length !== 14) {
      setFormError("Informe um CNPJ válido com 14 dígitos ou deixe em branco.");
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      const res = await fetch("/api/companies", {
        body: JSON.stringify({
          cnpj: cnpjDigits || null,
          externalCode: externalCode.trim() || null,
          initialDepartments: selectedDepts,
          logoUrl: logoUrl.trim() || null,
          name: name.trim(),
          replyToEmail: replyToEmail.trim() || null,
          senderEmail: senderEmail.trim() || null,
          senderName: senderName.trim() || null,
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });

      const json = (await res.json()) as {
        company?: CompanyWithStats;
        error?: string;
      };
      if (!res.ok || !json.company) {
        throw new Error(json.error ?? "Não foi possível cadastrar a empresa.");
      }

      setCompanies((prev) => [...prev, json.company!]);
      setModalOpen(false);
      resetModal();
      setToast({
        message: `Empresa "${json.company.name}" cadastrada com sucesso.`,
        tone: "success",
      });
      router.refresh();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Não foi possível cadastrar a empresa.",
      );
    } finally {
      setSaving(false);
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

      {/* Cabeçalho */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Empresas
          </h1>
          <p className="text-sm text-slate-600">
            Cadastre suas empresas e organize os departamentos de assinatura de
            cada uma.
          </p>
        </div>

        {isGlobalAdmin ? (
          <button
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            onClick={() => {
              resetModal();
              setModalOpen(true);
            }}
            type="button"
          >
            <Plus className="size-4" />
            Nova Empresa
          </button>
        ) : null}
      </div>

      {/* Busca */}
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-9 text-sm text-slate-900 shadow-2xs placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome, CNPJ ou código RM..."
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

      {/* Listagem */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Building2 className="mx-auto size-10 text-slate-300" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            {search
              ? "Nenhuma empresa encontrada"
              : "Nenhuma empresa cadastrada"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {search
              ? `Não encontramos resultados para "${search}". Tente buscar por outro nome ou CNPJ.`
              : "Clique em “Nova Empresa” para cadastrar a primeira empresa."}
          </p>
          {search ? (
            <button
              className="mt-4 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              onClick={() => setSearch("")}
              type="button"
            >
              Limpar busca
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((company) => {
            const cnpjFormatted = company.cnpj
              ? formatCnpjInput(company.cnpj)
              : null;
            return (
              <div
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs transition hover:border-slate-300 hover:shadow-sm"
                key={company.id}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {company.logoUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          alt={company.name}
                          className="size-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1"
                          src={company.logoUrl}
                        />
                      ) : (
                        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-sm font-bold text-indigo-700">
                          {getCompanyInitials(company.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-slate-900">
                          {company.name}
                        </h2>
                        <p className="truncate text-xs text-slate-500">
                          {cnpjFormatted
                            ? `CNPJ ${cnpjFormatted}`
                            : "CNPJ não informado"}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        company.active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {company.active ? "Ativa" : "Inativa"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 font-medium text-slate-700">
                      <FolderKanban className="size-3.5 text-indigo-600" />
                      {company.activeDepartmentCount}{" "}
                      {company.activeDepartmentCount === 1
                        ? "departamento ativo"
                        : "departamentos ativos"}
                    </span>
                    {company.externalCode ? (
                      <span className="rounded-lg bg-slate-50 px-2.5 py-1 font-medium text-slate-600">
                        Coligada RM: {company.externalCode}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                  <span className="text-xs text-slate-500">
                    {company.envelopeCount}{" "}
                    {company.envelopeCount === 1 ? "envelope" : "envelopes"}
                  </span>
                  <Link
                    className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                    href={`/settings/empresas/${company.id}`}
                  >
                    Gerenciar
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Nova Empresa */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) {
              setModalOpen(false);
            }
          }}
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Nova Empresa
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Preencha os dados principais da empresa. Os identificadores
                  internos são gerados automaticamente.
                </p>
              </div>
              <button
                aria-label="Fechar"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                type="button"
              >
                <X className="size-4" />
              </button>
            </div>

            {formError ? (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {formError}
              </div>
            ) : null}

            <form
              className="mt-5 space-y-4"
              onSubmit={(e) => void handleCreateCompany(e)}
            >
              <div>
                <label
                  className="mb-1 block text-xs font-semibold text-slate-700"
                  htmlFor="new-company-name"
                >
                  Nome da Empresa *
                </label>
                <input
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="new-company-name"
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Grupo 7 / UniRios"
                  ref={nameInputRef}
                  required
                  type="text"
                  value={name}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    className="mb-1 block text-xs font-semibold text-slate-700"
                    htmlFor="new-company-cnpj"
                  >
                    CNPJ <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    id="new-company-cnpj"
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
                    htmlFor="new-company-rm"
                  >
                    Código Externo / Coligada RM{" "}
                    <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    id="new-company-rm"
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
                  htmlFor="new-company-sender"
                >
                  Nome do Remetente nos E-mails{" "}
                  <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <input
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  id="new-company-sender"
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Ex.: UniRios Assinatura Digital"
                  type="text"
                  value={senderName}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Se vazio, usa o nome da empresa
                </p>
              </div>

              {/* Configuração de E-mail (Microsoft 365) */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    Configuração de E-mail (Microsoft 365)
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Opcional. Se vazio, será usado o remetente padrão do sistema.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      className="mb-1 block text-xs font-semibold text-slate-700"
                      htmlFor="new-company-sender-email"
                    >
                      E-mail remetente{" "}
                      <span className="font-normal text-slate-400">(opcional)</span>
                    </label>
                    <input
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      id="new-company-sender-email"
                      onChange={(e) => setSenderEmail(e.target.value)}
                      placeholder="assinatura@empresa.com.br"
                      type="email"
                      value={senderEmail}
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Caixa compartilhada autorizada no grupo RBAC do Exchange Online.
                    </p>
                  </div>
                  <div>
                    <label
                      className="mb-1 block text-xs font-semibold text-slate-700"
                      htmlFor="new-company-reply-to-email"
                    >
                      E-mail de resposta (Reply-To){" "}
                      <span className="font-normal text-slate-400">(opcional)</span>
                    </label>
                    <input
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      id="new-company-reply-to-email"
                      onChange={(e) => setReplyToEmail(e.target.value)}
                      placeholder="rh@empresa.com.br"
                      type="email"
                      value={replyToEmail}
                    />
                  </div>
                </div>
              </div>

              {/* Logotipo com prévia instantânea */}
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
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                      <Upload className="size-3.5" />
                      Enviar imagem (PNG/JPG/SVG)
                      <input
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={handleLogoFileChange}
                        type="file"
                      />
                    </label>
                  </div>
                  <div className="flex h-16 w-28 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2 text-center">
                    {logoUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        alt="Prévia do logotipo"
                        className="max-h-12 max-w-full object-contain"
                        src={logoUrl}
                      />
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        Prévia da logo
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Departamentos iniciais */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs font-semibold text-slate-800">
                  Departamentos iniciais
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Marque os departamentos que já deseja criar junto com a
                  empresa:
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {INITIAL_DEPT_SUGGESTIONS.map((dept) => {
                    const checked = selectedDepts.includes(dept);
                    return (
                      <label
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                          checked
                            ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                        key={dept}
                      >
                        <input
                          checked={checked}
                          className="accent-indigo-600"
                          onChange={() => toggleInitialDept(dept)}
                          type="checkbox"
                        />
                        {dept}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  disabled={saving}
                  type="submit"
                >
                  {saving ? "Salvando..." : "Criar Empresa"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
