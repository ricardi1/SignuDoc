"use client";

import { CheckIcon, CopyIcon, ExternalLinkIcon, Link2Icon } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { ShellButton } from "@/components/shared/form-shell";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { FolderRecord } from "@/lib/folders-tags";
import type { PublicSigningLinkRecord } from "@/lib/public-links";

type PublicLinkDialogProps = {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  templateId: string;
  templateName: string;
};

function formatDateMask(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function isoToBrDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear());
  return `${day}/${month}/${year}`;
}

export function PublicLinkDialog({
  onOpenChange,
  open,
  templateId,
  templateName,
}: PublicLinkDialogProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copied, setCopied] = useState(false);

  const [link, setLink] = useState<PublicSigningLinkRecord | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [folders, setFolders] = useState<FolderRecord[]>([]);

  const [isActive, setIsActive] = useState(true);
  const [maxSubmissions, setMaxSubmissions] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [folderId, setFolderId] = useState("");

  useEffect(() => {
    if (!open) return;

    let active = true;
    setLoading(true);
    setError(null);
    setSavedNotice(false);

    async function load() {
      try {
        const [linkRes, foldersRes] = await Promise.all([
          fetch(`/api/templates/${encodeURIComponent(templateId)}/public-link`),
          fetch("/api/folders"),
        ]);

        if (!active) return;

        if (foldersRes.ok) {
          const foldersPayload = (await foldersRes.json().catch(() => null)) as {
            folders?: FolderRecord[];
          } | null;
          setFolders(foldersPayload?.folders ?? []);
        }

        const payload = (await linkRes.json().catch(() => null)) as {
          error?: string;
          link?: PublicSigningLinkRecord | null;
          publicUrl?: string | null;
          qrCodeDataUrl?: string | null;
        } | null;

        if (!linkRes.ok) {
          setError(payload?.error ?? "Não foi possível carregar o link público.");
          return;
        }

        const loadedLink = payload?.link ?? null;
        setLink(loadedLink);
        setPublicUrl(payload?.publicUrl ?? null);
        setQrCodeDataUrl(payload?.qrCodeDataUrl ?? null);

        if (loadedLink) {
          setIsActive(loadedLink.isActive);
          setMaxSubmissions(
            loadedLink.maxSubmissions !== null
              ? String(loadedLink.maxSubmissions)
              : "",
          );
          setExpiresAt(isoToBrDate(loadedLink.expiresAt));
          setFolderId(loadedLink.folderId ?? "");
        } else {
          setIsActive(true);
          setMaxSubmissions("");
          setExpiresAt("");
          setFolderId("");
        }
      } catch {
        if (active) {
          setError("Não foi possível carregar o link público.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [open, templateId]);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(false);

    const parsedMax =
      maxSubmissions.trim().length > 0
        ? Number.parseInt(maxSubmissions.trim(), 10)
        : null;

    if (parsedMax !== null && (!Number.isSafeInteger(parsedMax) || parsedMax <= 0)) {
      setError("Informe um limite máximo válido (número inteiro positivo).");
      setSaving(false);
      return;
    }

    try {
      const response = await fetch(
        `/api/templates/${encodeURIComponent(templateId)}/public-link`,
        {
          body: JSON.stringify({
            expiresAt: expiresAt.trim() || null,
            folderId: folderId || null,
            isActive,
            maxSubmissions: parsedMax,
          }),
          headers: { "content-type": "application/json" },
          method: "PUT",
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        link?: PublicSigningLinkRecord;
        publicUrl?: string;
        qrCodeDataUrl?: string;
      } | null;

      if (!response.ok || !payload?.link) {
        setError(payload?.error ?? "Não foi possível salvar o link público.");
        return;
      }

      setLink(payload.link);
      setPublicUrl(payload.publicUrl ?? null);
      setQrCodeDataUrl(payload.qrCodeDataUrl ?? null);
      setSavedNotice(true);
    } catch {
      setError("Não foi possível salvar o link público.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts.
    }
  }

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2Icon aria-hidden="true" className="size-4 text-(--accent)" />
            Link Público — {templateName}
          </DialogTitle>
          <DialogDescription>
            Compartilhe um link fixo ou QR Code para que qualquer pessoa preencha
            seus dados e assine este modelo automaticamente.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="py-6 text-center text-sm text-(--secondary)">
            Carregando configurações...
          </p>
        ) : (
          <form className="space-y-4" onSubmit={handleSave}>
            {error ? (
              <div className="notice notice-danger text-sm" role="alert">
                {error}
              </div>
            ) : null}

            {savedNotice ? (
              <div className="notice notice-success text-sm" role="status">
                Configurações do link público salvas com sucesso.
              </div>
            ) : null}

            {publicUrl ? (
              <div className="well space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  {qrCodeDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      alt={`QR Code do link público de ${templateName}`}
                      className="size-28 shrink-0 rounded-xl bg-white p-1.5 ring-1 ring-(--border)"
                      src={qrCodeDataUrl}
                    />
                  ) : null}
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs font-semibold text-(--secondary)">
                      URL do link público ({link?.submissionsCount ?? 0}{" "}
                      {link?.submissionsCount === 1
                        ? "preenchimento"
                        : "preenchimentos"}
                      )
                    </p>
                    <p className="break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-xs text-(--fg) ring-1 ring-(--border)">
                      {publicUrl}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="btn-quiet text-xs"
                        onClick={() => void handleCopy()}
                        type="button"
                      >
                        {copied ? (
                          <CheckIcon aria-hidden="true" className="size-3.5" />
                        ) : (
                          <CopyIcon aria-hidden="true" className="size-3.5" />
                        )}
                        {copied ? "Copiado!" : "Copiar URL"}
                      </button>
                      <a
                        className="btn-quiet text-xs"
                        href={publicUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <ExternalLinkIcon
                          aria-hidden="true"
                          className="size-3.5"
                        />
                        Abrir link
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <label className="flex items-center gap-2.5 text-sm font-semibold text-(--fg)">
              <input
                checked={isActive}
                className="size-4 accent-(--accent)"
                disabled={saving}
                onChange={(event) => setIsActive(event.target.checked)}
                type="checkbox"
              />
              Link público ativo
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5">
                <span className="text-xs font-semibold text-(--secondary)">
                  Limite de preenchimentos (opcional)
                </span>
                <input
                  className="field-input"
                  disabled={saving}
                  inputMode="numeric"
                  min={1}
                  onChange={(event) => setMaxSubmissions(event.target.value)}
                  placeholder="Sem limite"
                  type="number"
                  value={maxSubmissions}
                />
              </label>

              <label className="grid gap-1.5">
                <span className="text-xs font-semibold text-(--secondary)">
                  Data de expiração (DD/MM/AAAA)
                </span>
                <input
                  className="field-input"
                  disabled={saving}
                  inputMode="numeric"
                  maxLength={10}
                  onChange={(event) =>
                    setExpiresAt(formatDateMask(event.target.value))
                  }
                  placeholder="Sem expiração"
                  type="text"
                  value={expiresAt}
                />
              </label>
            </div>

            <label className="grid gap-1.5">
              <span className="text-xs font-semibold text-(--secondary)">
                Pasta de destino (opcional)
              </span>
              <select
                className="field-input"
                disabled={saving}
                onChange={(event) => setFolderId(event.target.value)}
                value={folderId}
              >
                <option value="">Sem pasta</option>
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <ShellButton
                disabled={saving}
                onClick={() => onOpenChange(false)}
                variant="secondary"
              >
                Fechar
              </ShellButton>
              <ShellButton loading={saving} type="submit">
                {link ? "Salvar alterações" : "Ativar link público"}
              </ShellButton>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
