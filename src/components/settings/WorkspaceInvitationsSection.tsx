"use client";

import {
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  MailIcon,
  RefreshCwIcon,
  Trash2Icon,
  UserPlusIcon,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { FieldShell } from "@/components/shared/form-shell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { WorkspaceInvitationRecord } from "@/lib/workspace-invitations";
import type { WorkspaceRoleRecord } from "@/lib/workspace-rbac";

type WorkspaceInvitationsSectionProps = {
  roles: WorkspaceRoleRecord[];
  workspaceId: string;
};

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function WorkspaceInvitationsSection({
  roles,
  workspaceId,
}: WorkspaceInvitationsSectionProps) {
  const [invitations, setInvitations] = useState<WorkspaceInvitationRecord[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    message: string;
    tone: "error" | "success";
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Invite modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    email: string;
    emailSent: boolean;
    emailWarning: string | null;
    inviteUrl: string;
  } | null>(null);

  // Revoke confirmation
  const [revokeTarget, setRevokeTarget] =
    useState<WorkspaceInvitationRecord | null>(null);

  const loadInvitations = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/workspace/invitations", {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as {
        invitations?: WorkspaceInvitationRecord[];
      } | null;

      if (response.ok && payload?.invitations) {
        setInvitations(payload.invitations);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations, workspaceId]);

  useEffect(() => {
    if (!roleId && roles.length > 0) {
      const defaultRole =
        roles.find((r) => r.slug === "operator") ?? roles[0]!;
      setRoleId(defaultRole.id);
    }
  }, [roleId, roles]);

  async function copyLink(url: string, id: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 2200);
    } catch {
      // Clipboard unavailable
    }
  }

  function openInviteModal() {
    setEmail("");
    setCreatedResult(null);
    setFeedback(null);
    if (!roleId && roles.length > 0) {
      const defaultRole =
        roles.find((r) => r.slug === "operator") ?? roles[0]!;
      setRoleId(defaultRole.id);
    }
    setModalOpen(true);
  }

  async function handleCreateInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSending || !email.trim() || !roleId) {
      return;
    }

    setIsSending(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/workspace/invitations", {
        body: JSON.stringify({ email: email.trim(), roleId }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        emailSent?: boolean;
        emailWarning?: string | null;
        error?: string;
        inviteUrl?: string;
      } | null;

      if (!response.ok || !payload?.inviteUrl) {
        setFeedback({
          message: payload?.error ?? "Não foi possível criar o convite.",
          tone: "error",
        });
        return;
      }

      setCreatedResult({
        email: email.trim().toLowerCase(),
        emailSent: Boolean(payload.emailSent),
        emailWarning: payload.emailWarning ?? null,
        inviteUrl: payload.inviteUrl,
      });
      await loadInvitations();
    } finally {
      setIsSending(false);
    }
  }

  async function handleResend(invitation: WorkspaceInvitationRecord) {
    if (busyId) {
      return;
    }
    setBusyId(invitation.id);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspace/invitations/${encodeURIComponent(invitation.id)}/resend`,
        { method: "POST" },
      );
      const payload = (await response.json().catch(() => null)) as {
        emailSent?: boolean;
        emailWarning?: string | null;
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível reenviar o convite.",
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: payload?.emailSent
          ? `Convite reenviado para ${invitation.email} (validade renovada por 7 dias).`
          : (payload?.emailWarning ??
            "Link do convite renovado por 7 dias. Copie o link para enviar manualmente."),
        tone: payload?.emailSent ? "success" : "error",
      });
      await loadInvitations();
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget || busyId) {
      return;
    }
    setBusyId(revokeTarget.id);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/workspace/invitations/${encodeURIComponent(revokeTarget.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setFeedback({
          message: payload?.error ?? "Não foi possível revogar o convite.",
          tone: "error",
        });
        return;
      }

      setFeedback({
        message: `Convite para ${revokeTarget.email} revogado.`,
        tone: "success",
      });
      setRevokeTarget(null);
      await loadInvitations();
    } finally {
      setBusyId(null);
    }
  }

  const pendingInvitations = invitations.filter((i) => i.status === "pending");
  const selectedRole = roles.find((r) => r.id === roleId);

  return (
    <div className="space-y-4 border-t border-(--border) pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-(--fg)">
            Convites pendentes ({pendingInvitations.length})
          </h3>
          <p className="text-xs text-(--secondary)">
            Envie convites por e-mail ou compartilhe o link diretamente com o
            perfil já definido.
          </p>
        </div>
        <Button
          className="h-9 min-h-0 gap-2 rounded-xl px-3.5 text-sm font-medium whitespace-nowrap"
          onClick={openInviteModal}
          size="sm"
          type="button"
          variant="default"
        >
          <UserPlusIcon className="h-4 w-4" />+ Convidar usuário
        </Button>
      </div>

      {feedback ? (
        <p
          className={
            feedback.tone === "success"
              ? "notice notice-success text-sm"
              : "notice notice-danger text-sm"
          }
          role="status"
        >
          {feedback.message}
        </p>
      ) : null}

      {loading ? (
        <p className="text-xs text-(--tertiary)">Carregando convites…</p>
      ) : pendingInvitations.length === 0 ? (
        <p className="rounded-xl border border-dashed border-(--border) bg-(--surface-subtle) px-4 py-3 text-xs text-(--tertiary)">
          Nenhum convite pendente no momento.
        </p>
      ) : (
        <div className="divide-y divide-(--border) rounded-2xl border border-(--border) bg-(--paper)">
          {pendingInvitations.map((inv) => (
            <div
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              key={inv.id}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-bold text-(--fg)">
                    {inv.email}
                  </span>
                  <span className="rounded-full bg-(--surface-subtle) px-2.5 py-0.5 text-[0.7rem] font-semibold text-(--secondary) ring-1 ring-(--border)">
                    {inv.roleName}
                  </span>
                </div>
                <p className="text-xs text-(--tertiary)">
                  Expira em {formatShortDate(inv.expiresAt)}
                  {inv.invitedByName
                    ? ` · Convidado por ${inv.invitedByName}`
                    : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {inv.inviteUrl ? (
                  <button
                    className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface)"
                    onClick={() => void copyLink(inv.inviteUrl!, inv.id)}
                    type="button"
                  >
                    {copiedId === inv.id ? (
                      <>
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-600" />
                        Copiado!
                      </>
                    ) : (
                      <>
                        <CopyIcon className="h-3.5 w-3.5" />
                        Copiar link
                      </>
                    )}
                  </button>
                ) : null}
                <button
                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-(--fg) transition hover:bg-(--surface) disabled:opacity-50"
                  disabled={busyId === inv.id}
                  onClick={() => void handleResend(inv)}
                  type="button"
                >
                  {busyId === inv.id ? (
                    <Loader2Icon className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCwIcon className="h-3.5 w-3.5" />
                  )}
                  Reenviar e-mail
                </button>
                <button
                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-(--border) bg-white px-2.5 text-xs font-medium text-rose-700 transition hover:border-rose-300 hover:bg-rose-50 disabled:opacity-50"
                  disabled={busyId === inv.id}
                  onClick={() => setRevokeTarget(inv)}
                  type="button"
                >
                  <Trash2Icon className="h-3.5 w-3.5" />
                  Revogar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal de Convite */}
      <Dialog
        onOpenChange={(open) => {
          if (!open && !isSending) {
            setModalOpen(false);
          }
        }}
        open={modalOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {createdResult ? "Convite criado" : "Convidar usuário"}
            </DialogTitle>
            <DialogDescription>
              {createdResult
                ? "O convite está pronto. Você pode copiar o link abaixo para compartilhar diretamente."
                : "Informe o e-mail e escolha o perfil (alçada) que o usuário terá nesta empresa."}
            </DialogDescription>
          </DialogHeader>

          {createdResult ? (
            <div className="space-y-4">
              {createdResult.emailSent ? (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <MailIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    E-mail de convite enviado para{" "}
                    <strong>{createdResult.email}</strong>.
                  </span>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  {createdResult.emailWarning ??
                    "Não foi possível enviar o e-mail automaticamente. Envie o link abaixo manualmente."}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold text-(--secondary)">
                  Link do convite (válido por 7 dias)
                </p>
                <div className="break-all rounded-xl border border-(--border) bg-(--surface-subtle) p-3 font-mono text-xs text-(--fg)">
                  {createdResult.inviteUrl}
                </div>
                <Button
                  className="w-full gap-2"
                  onClick={() =>
                    void copyLink(createdResult.inviteUrl, "modal-invite-link")
                  }
                  type="button"
                  variant="default"
                >
                  {copiedId === "modal-invite-link" ? (
                    <>
                      <CheckIcon className="h-4 w-4" />
                      Copiado!
                    </>
                  ) : (
                    <>
                      <CopyIcon className="h-4 w-4" />
                      Copiar link do convite
                    </>
                  )}
                </Button>
              </div>

              <DialogFooter>
                <Button
                  onClick={() => setModalOpen(false)}
                  type="button"
                  variant="outline"
                >
                  Concluir
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => void handleCreateInvite(e)}
            >
              <FieldShell
                disabled={isSending}
                label="E-mail do convidado"
                name="invite-user-email"
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@empresa.com.br"
                readOnly={false}
                type="email"
                value={email}
              />

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-(--secondary)">
                  Perfil (Alçada)
                </span>
                <select
                  className="field-input w-full"
                  disabled={isSending}
                  onChange={(e) => setRoleId(e.target.value)}
                  value={roleId}
                >
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
                {selectedRole?.description ? (
                  <p className="text-xs text-(--tertiary)">
                    {selectedRole.description}
                  </p>
                ) : null}
              </label>

              <DialogFooter>
                <Button
                  disabled={isSending}
                  onClick={() => setModalOpen(false)}
                  type="button"
                  variant="outline"
                >
                  Cancelar
                </Button>
                <Button
                  disabled={isSending || !email.trim() || !roleId}
                  type="submit"
                  variant="default"
                >
                  {isSending ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : null}
                  {isSending ? "Enviando..." : "Enviar convite"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal de confirmação de revogação */}
      <Dialog
        onOpenChange={(open) => {
          if (!open && !busyId) {
            setRevokeTarget(null);
          }
        }}
        open={Boolean(revokeTarget)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revogar convite</DialogTitle>
            <DialogDescription>
              Tem certeza de que deseja revogar o convite enviado para{" "}
              <strong>{revokeTarget?.email}</strong>? O link deixará de
              funcionar imediatamente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              disabled={busyId !== null}
              onClick={() => setRevokeTarget(null)}
              type="button"
              variant="outline"
            >
              Cancelar
            </Button>
            <Button
              disabled={busyId !== null}
              onClick={() => void handleConfirmRevoke()}
              type="button"
              variant="destructive"
            >
              {busyId ? "Revogando..." : "Confirmar revogação"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
