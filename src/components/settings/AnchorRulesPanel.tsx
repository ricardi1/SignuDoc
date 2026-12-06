"use client";

import { Anchor, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { AnchorFieldType, AnchorRuleRecord } from "@/lib/anchor-rules";
import type { CompanyRecord } from "@/lib/companies";

const FIELD_TYPE_LABELS: Record<AnchorFieldType, string> = {
  checkbox: "Caixa de seleção (CHK)",
  cpf: "CPF / Documento auto (CPF)",
  date: "Data automática (DAT)",
  initials: "Rubrica (RUB)",
  name: "Nome automático (NOM)",
  signature: "Assinatura (ASS)",
  text: "Texto preenchível (TXT)",
};

type AnchorRulesPanelProps = {
  companyId?: string | null;
  isGlobalAdmin?: boolean;
  workspaceId: string;
  workspaceName: string;
};

type RuleFormState = {
  active: boolean;
  applyAllOccurrences: boolean;
  fieldType: AnchorFieldType;
  height: string;
  maskBackground: boolean;
  offsetX: string;
  offsetY: string;
  prefix: string;
  required: boolean;
  width: string;
};

const EMPTY_FORM: RuleFormState = {
  active: true,
  applyAllOccurrences: false,
  fieldType: "signature",
  height: "48",
  maskBackground: true,
  offsetX: "0",
  offsetY: "0",
  prefix: "",
  required: true,
  width: "180",
};

export function AnchorRulesPanel({
  companyId,
  isGlobalAdmin = false,
  workspaceId,
  workspaceName,
}: AnchorRulesPanelProps) {
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [selectedScope, setSelectedScope] = useState<string>(
    companyId || (isGlobalAdmin ? "global" : "cmp_default"),
  );
  const [rules, setRules] = useState<AnchorRuleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [form, setForm] = useState<RuleFormState>(EMPTY_FORM);

  useEffect(() => {
    if (!isGlobalAdmin) return;
    fetch("/api/companies", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { companies?: CompanyRecord[] } | null) => {
        if (json?.companies) {
          setCompanies(json.companies);
        }
      })
      .catch(() => undefined);
  }, [isGlobalAdmin]);

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        selectedScope === "global" || selectedScope.startsWith("cmp_")
          ? `/api/companies/${encodeURIComponent(selectedScope)}/anchors`
          : `/api/workspaces/${encodeURIComponent(workspaceId)}/anchors`;

      const res = await fetch(endpoint, { cache: "no-store" });
      const data = (await res.json()) as {
        error?: string;
        rules?: AnchorRuleRecord[];
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Erro ao carregar regras de âncoras.");
      }
      setRules(data.rules ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao carregar regras.",
      );
    } finally {
      setLoading(false);
    }
  }, [selectedScope, workspaceId]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const startEdit = (rule: AnchorRuleRecord) => {
    setEditingRuleId(rule.id);
    setForm({
      active: rule.active,
      applyAllOccurrences: rule.applyAllOccurrences,
      fieldType: rule.fieldType,
      height: String(rule.height),
      maskBackground: rule.maskBackground,
      offsetX: String(rule.offsetX),
      offsetY: String(rule.offsetY),
      prefix: rule.prefix,
      required: rule.required,
      width: String(rule.width),
    });
    setNotice(null);
    setError(null);
  };

  const resetForm = () => {
    setEditingRuleId(null);
    setForm(EMPTY_FORM);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const payload = {
      active: form.active,
      applyAllOccurrences: form.applyAllOccurrences,
      fieldType: form.fieldType,
      height: Number(form.height),
      maskBackground: form.maskBackground,
      offsetX: Number(form.offsetX),
      offsetY: Number(form.offsetY),
      prefix: form.prefix.trim().toUpperCase(),
      required: form.required,
      width: Number(form.width),
    };

    try {
      const base =
        selectedScope === "global" || selectedScope.startsWith("cmp_")
          ? `/api/companies/${encodeURIComponent(selectedScope)}/anchors`
          : `/api/workspaces/${encodeURIComponent(workspaceId)}/anchors`;
      const url = editingRuleId
        ? `${base}/${encodeURIComponent(editingRuleId)}`
        : base;
      const method = editingRuleId ? "PATCH" : "POST";

      const res = await fetch(url, {
        body: JSON.stringify(payload),
        headers: { "content-type": "application/json" },
        method,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Não foi possível salvar a regra.");
      }

      setNotice(
        selectedScope === "global"
          ? `Regra global ${payload.prefix} salva com sucesso.`
          : `Regra ${payload.prefix} salva para esta empresa.`,
      );
      resetForm();
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar regra.");
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreOrDelete = async (rule: AnchorRuleRecord) => {
    setError(null);
    setNotice(null);
    try {
      const base =
        selectedScope === "global" || selectedScope.startsWith("cmp_")
          ? `/api/companies/${encodeURIComponent(selectedScope)}/anchors`
          : `/api/workspaces/${encodeURIComponent(workspaceId)}/anchors`;
      const res = await fetch(`${base}/${encodeURIComponent(rule.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Não foi possível remover a regra.");
      }
      setNotice(
        rule.overridesGlobal
          ? `Prefixo ${rule.prefix} restaurado para o padrão global.`
          : `Prefixo ${rule.prefix} removido.`,
      );
      await loadRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover regra.");
    }
  };

  const isGlobalScope = selectedScope === "global";

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Anchor className="size-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Motor de Âncoras (<code>[[PREFIXO_PAPEL]]</code>)
              </h2>
              <p className="text-sm text-slate-600">
                Regras globais são herdadas por todas as empresas. Personalize
                dimensões, máscara branca ou desative prefixos por empresa sem
                alterar o padrão global ({workspaceName}).
              </p>
            </div>
          </div>

          {isGlobalAdmin ? (
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-600">
                Escopo:
              </label>
              <select
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                onChange={(e) => {
                  resetForm();
                  setSelectedScope(e.target.value);
                }}
                value={selectedScope}
              >
                <option value="global">Global (todas as empresas)</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    Empresa: {c.name} ({c.slug})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        {error ? (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            {notice}
          </div>
        ) : null}

        <div className="mt-5 overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2.5">Prefixo</th>
                <th className="px-3 py-2.5">Tipo</th>
                <th className="px-3 py-2.5">Dimensões (pt)</th>
                <th className="px-3 py-2.5">Offset (X / Y)</th>
                <th className="px-3 py-2.5">Origem &amp; Status</th>
                <th className="px-3 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {loading ? (
                <tr>
                  <td
                    className="px-3 py-6 text-center text-slate-500"
                    colSpan={6}
                  >
                    Carregando regras de âncoras...
                  </td>
                </tr>
              ) : rules.length === 0 ? (
                <tr>
                  <td
                    className="px-3 py-6 text-center text-slate-500"
                    colSpan={6}
                  >
                    Nenhuma regra configurada.
                  </td>
                </tr>
              ) : (
                rules.map((rule) => (
                  <tr className="hover:bg-slate-50/70" key={rule.id}>
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-900">
                      <code>[[{rule.prefix}_PAPEL]]</code>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-700">
                      {FIELD_TYPE_LABELS[rule.fieldType] ?? rule.fieldType}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-700">
                      {rule.width} × {rule.height}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-700">
                      {rule.offsetX} / {rule.offsetY}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      <div className="flex flex-wrap gap-1">
                        {rule.isGlobalDefault ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            Global (herdado)
                          </span>
                        ) : (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                            Customizado da empresa
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            rule.active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {rule.active ? "Ativo" : "Desativado"}
                        </span>
                        {rule.maskBackground ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                            Máscara branca
                          </span>
                        ) : null}
                        {rule.applyAllOccurrences ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                            Todas ocorrências
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          onClick={() => startEdit(rule)}
                          type="button"
                        >
                          {!isGlobalScope && rule.isGlobalDefault
                            ? "Personalizar"
                            : "Editar"}
                        </button>
                        {!isGlobalScope && !rule.isGlobalDefault ? (
                          <button
                            className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                            onClick={() => void handleRestoreOrDelete(rule)}
                            title={
                              rule.overridesGlobal
                                ? "Restaurar padrão global"
                                : "Remover prefixo exclusivo da empresa"
                            }
                            type="button"
                          >
                            {rule.overridesGlobal ? (
                              <>
                                <RotateCcw className="size-3" />
                                Restaurar global
                              </>
                            ) : (
                              <Trash2 className="size-3.5" />
                            )}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Formulário de criação / edição */}
      <form
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            {editingRuleId
              ? `Editando prefixo ${form.prefix}`
              : isGlobalScope
                ? "Cadastrar novo prefixo global"
                : "Cadastrar novo prefixo exclusivo da empresa"}
          </h3>
          {editingRuleId ? (
            <button
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
              onClick={resetForm}
              type="button"
            >
              Cancelar edição
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Prefixo (maiúsculas)
            </label>
            <input
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              disabled={Boolean(editingRuleId)}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  prefix: e.target.value.toUpperCase(),
                }))
              }
              placeholder="Ex.: ASSM"
              required
              value={form.prefix}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Tipo de campo
            </label>
            <select
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  fieldType: e.target.value as AnchorFieldType,
                }))
              }
              value={form.fieldType}
            >
              {Object.entries(FIELD_TYPE_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Largura (pt)
            </label>
            <input
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              max="600"
              min="8"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, width: e.target.value }))
              }
              required
              step="1"
              type="number"
              value={form.width}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Altura (pt)
            </label>
            <input
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              max="600"
              min="8"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, height: e.target.value }))
              }
              required
              step="1"
              type="number"
              value={form.height}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Offset X (pt)
              </label>
              <input
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                max="500"
                min="-500"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, offsetX: e.target.value }))
                }
                step="1"
                type="number"
                value={form.offsetX}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Offset Y (pt)
              </label>
              <input
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                max="500"
                min="-500"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, offsetY: e.target.value }))
                }
                step="1"
                type="number"
                value={form.offsetY}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-700">
          <label className="inline-flex items-center gap-2">
            <input
              checked={form.maskBackground}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  maskBackground: e.target.checked,
                }))
              }
              type="checkbox"
            />
            Cobrir texto da tag com máscara branca
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              checked={form.applyAllOccurrences}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  applyAllOccurrences: e.target.checked,
                }))
              }
              type="checkbox"
            />
            Aplicar em todas as ocorrências do PDF
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              checked={form.required}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, required: e.target.checked }))
              }
              type="checkbox"
            />
            Campo obrigatório
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              checked={form.active}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, active: e.target.checked }))
              }
              type="checkbox"
            />
            Regra ativa
          </label>
        </div>

        <div className="flex justify-end">
          <button
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            disabled={saving}
            type="submit"
          >
            <Plus className="size-4" />
            {saving
              ? "Salvando..."
              : editingRuleId
                ? "Salvar alterações"
                : "Adicionar prefixo"}
          </button>
        </div>
      </form>
    </div>
  );
}
