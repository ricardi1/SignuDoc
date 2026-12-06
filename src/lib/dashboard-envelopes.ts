/** Dias pendentes para considerar um envelope atrasado. */
export const OVERDUE_DAYS = 3;

export type DashboardStatusChip =
  | "all"
  | "completed"
  | "expired_or_voided"
  | "overdue"
  | "pending";

export type DashboardStatusCounts = Record<DashboardStatusChip, number>;

export type DashboardSignerSummary = {
  email: string;
  id: string;
  lastNotifiedAt: number | null;
  lastNudgedAt: number | null;
  name: string;
  role: string;
  signedAt: number | null;
  status: string;
  taxId: string | null;
};

export type DashboardEnvelopeSummaryItem = {
  completedAt?: number | null;
  createdAt?: number;
  createdAtLabel: string;
  expired?: boolean;
  expiresAt?: number | null;
  id: string;
  sentAt?: number | null;
  signers?: readonly DashboardSignerSummary[];
  status: "completed" | "declined" | "draft" | "queued" | "sent" | "voided";
  title: string;
};

const VALID_STATUS_CHIPS: readonly DashboardStatusChip[] = [
  "all",
  "pending",
  "completed",
  "expired_or_voided",
  "overdue",
];

export function parseDashboardStatusChip(
  raw: string | null | undefined,
): DashboardStatusChip {
  if (!raw) {
    return "all";
  }
  const normalized = raw.trim().toLowerCase();
  return (
    VALID_STATUS_CHIPS.find((chip) => chip === normalized) ?? "all"
  );
}

export function isEnvelopeOverdue(
  envelope: {
    createdAt?: number;
    expired?: boolean;
    sentAt?: number | null;
    status: string;
  },
  nowUnix: number = Math.floor(Date.now() / 1000),
): boolean {
  if (envelope.status !== "sent" || envelope.expired) {
    return false;
  }
  const reference = envelope.sentAt ?? envelope.createdAt;
  if (!reference) {
    return false;
  }
  return nowUnix - reference >= OVERDUE_DAYS * 86_400;
}

export function formatRelativeTimePtBr(
  unixSeconds: number | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!unixSeconds) {
    return "—";
  }
  const diffSec = Math.max(0, Math.floor(nowMs / 1000) - unixSeconds);
  if (diffSec < 60) {
    return "agora";
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `há ${diffMin}min`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `há ${diffHours}h`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return "há 1 dia";
  }
  if (diffDays < 30) {
    return `há ${diffDays} dias`;
  }
  return formatShortDatePtBr(unixSeconds);
}

export function formatShortDatePtBr(
  unixSeconds: number | null | undefined,
): string {
  if (!unixSeconds) {
    return "—";
  }
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return "—";
  }
}

export function formatDateTimePtBr(
  unixSeconds: number | null | undefined,
): string {
  if (!unixSeconds) {
    return "—";
  }
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return "—";
  }
}

export function formatEnvelopeStatusPtBr(envelope: {
  expired?: boolean;
  status: string;
}): string {
  if (envelope.status === "sent" && envelope.expired) {
    return "Expirado";
  }
  switch (envelope.status) {
    case "completed":
      return "Concluído";
    case "declined":
      return "Recusado";
    case "draft":
      return "Rascunho";
    case "queued":
      return "Na fila";
    case "sent":
      return "Aguardando";
    case "voided":
      return "Cancelado";
    default:
      return envelope.status;
  }
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return /[",\r\n;]/.test(safe) ? `"${safe}"` : safe;
}

/**
 * Gera CSV UTF-8 com BOM (\uFEFF) para abertura limpa no Excel (pt-BR).
 */
export function buildEnvelopesCsv(
  envelopes: readonly DashboardEnvelopeSummaryItem[],
): string {
  const header = [
    "Título",
    "Status",
    "Progresso de Signatários",
    "Signatários Pendentes",
    "Criado em",
    "Concluído em",
  ];

  const rows = envelopes.map((env) => {
    const signers = env.signers ?? [];
    const signed = signers.filter((s) => s.signedAt !== null).length;
    const total = signers.length;
    const progress = total > 0 ? `${signed}/${total}` : "0/0";
    const pendingList = signers
      .filter((s) => s.signedAt === null)
      .map((s) => `${s.name} <${s.email}>`)
      .join(" | ");

    return [
      env.title,
      formatEnvelopeStatusPtBr(env),
      progress,
      pendingList || "—",
      env.createdAt ? formatDateTimePtBr(env.createdAt) : env.createdAtLabel,
      env.completedAt ? formatDateTimePtBr(env.completedAt) : "—",
    ]
      .map((cell) => escapeCsvCell(String(cell)))
      .join(",");
  });

  return `\uFEFF${header.map(escapeCsvCell).join(",")}\r\n${rows.join("\r\n")}`;
}
