import { isAdminUser } from "./auth/admin.ts";
import { type DbExecutor, getDb, queryMany } from "./db/connection.ts";
import { isEnvelopeExpired } from "./envelope-deadline.ts";
import { listEnvelopeOrganizations } from "./folders-tags.ts";
import { formatBrazilDateTimeFromUnix } from "./format-date.ts";
import type { EnvelopeStatus } from "./types/domain.ts";

export type ReportVolumeBucket = {
  color: string | null;
  count: number;
  id: string | null;
  name: string;
};

export type ReportEnvelopeRow = {
  completedAtLabel: string;
  createdAtLabel: string;
  folderName: string;
  id: string;
  status: EnvelopeStatus;
  statusLabel: string;
  tagNames: string[];
  title: string;
};

export type ReportsData = {
  byFolder: ReportVolumeBucket[];
  byTag: ReportVolumeBucket[];
  dateRange: {
    from: string;
    to: string;
  };
  isAdminScope: boolean;
  rows: ReportEnvelopeRow[];
  summary: {
    averageSigningLabel: string;
    averageSigningSeconds: number | null;
    completed: number;
    declinedOrExpired: number;
    pending: number;
    total: number;
  };
};

type RawReportEnvelopeRow = {
  completedAt: number | null;
  createdAt: number;
  expiresAt: number | null;
  id: string;
  sentAt: number | null;
  status: EnvelopeStatus;
  title: string;
};

const STATUS_LABELS: Record<EnvelopeStatus, string> = {
  completed: "Concluído",
  declined: "Recusado",
  draft: "Rascunho",
  queued: "Na fila",
  sent: "Enviado",
  voided: "Cancelado",
};

/**
 * Parses a date in "DD/MM/AAAA" or "YYYY-MM-DD" into Unix seconds in
 * America/Sao_Paulo (-03:00), either start-of-day (00:00:00) or end-of-day
 * (23:59:59). Returns null if empty or invalid.
 */
export function parseBrazilDateFilterToUnix(
  raw: string | null | undefined,
  boundary: "end" | "start",
): number | null {
  if (!raw) {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  let year: number;
  let month: number;
  let day: number;

  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);

  if (brMatch) {
    day = Number(brMatch[1]);
    month = Number(brMatch[2]);
    year = Number(brMatch[3]);
  } else if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1970) {
    return null;
  }

  const timePart = boundary === "start" ? "00:00:00" : "23:59:59";
  const isoString = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${timePart}-03:00`;
  const ms = Date.parse(isoString);

  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

export function formatAverageSigningDuration(
  seconds: number | null,
): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "—";
  }

  const totalMinutes = Math.round(seconds / 60);

  if (totalMinutes < 60) {
    return `${Math.max(1, totalMinutes)} min`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;

  if (totalHours < 24) {
    return remainingMinutes > 0
      ? `${totalHours}h ${remainingMinutes}min`
      : `${totalHours}h`;
  }

  const days = Math.floor(totalHours / 24);
  const remainingHours = totalHours % 24;
  const dayLabel = days === 1 ? "1 dia" : `${days} dias`;

  return remainingHours > 0 ? `${dayLabel} ${remainingHours}h` : dayLabel;
}

export async function getReportsDataForUser(
  userId: string,
  {
    from = "",
    to = "",
    workspaceId,
  }: {
    from?: string;
    to?: string;
    workspaceId?: string;
  } = {},
  database: DbExecutor = getDb(),
): Promise<ReportsData> {
  const isAdminScope = await isAdminUser(userId, database);
  const startUnix = parseBrazilDateFilterToUnix(from, "start");
  const endUnix = parseBrazilDateFilterToUnix(to, "end");

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (workspaceId) {
    params.push(workspaceId);
    conditions.push(`workspace_id = $${params.length}`);
  }

  if (!isAdminScope) {
    params.push(userId);
    conditions.push(`user_id = $${params.length}`);
  }

  if (startUnix !== null) {
    params.push(startUnix);
    conditions.push(`created_at >= $${params.length}`);
  }

  if (endUnix !== null) {
    params.push(endUnix);
    conditions.push(`created_at <= $${params.length}`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const envelopeRows = await queryMany<RawReportEnvelopeRow>(
    database,
    `
      SELECT
        id,
        title,
        status,
        created_at AS "createdAt",
        sent_at AS "sentAt",
        completed_at AS "completedAt",
        expires_at AS "expiresAt"
      FROM envelopes
      ${whereClause}
      ORDER BY created_at DESC, id DESC
    `,
    params,
  );

  const organizations = await listEnvelopeOrganizations(
    envelopeRows.map((row) => row.id),
    database,
  );

  const nowUnix = Math.floor(Date.now() / 1000);
  let completed = 0;
  let pending = 0;
  let declinedOrExpired = 0;
  let signingDurationSum = 0;
  let signingDurationCount = 0;

  const folderCounts = new Map<string, ReportVolumeBucket>();
  const tagCounts = new Map<string, ReportVolumeBucket>();
  const rows: ReportEnvelopeRow[] = [];

  for (const row of envelopeRows) {
    const expired = isEnvelopeExpired(
      { expiresAt: row.expiresAt, status: row.status },
      nowUnix,
    );

    if (row.status === "completed") {
      completed += 1;
      const startRef = row.sentAt ?? row.createdAt;
      if (typeof row.completedAt === "number" && row.completedAt >= startRef) {
        signingDurationSum += row.completedAt - startRef;
        signingDurationCount += 1;
      }
    } else if (
      row.status === "declined" ||
      row.status === "voided" ||
      expired
    ) {
      declinedOrExpired += 1;
    } else {
      pending += 1;
    }

    const org = organizations.get(row.id) ?? { folder: null, tags: [] };
    const folderKey = org.folder?.id ?? "__none__";
    const existingFolder = folderCounts.get(folderKey);

    if (existingFolder) {
      existingFolder.count += 1;
    } else {
      folderCounts.set(folderKey, {
        color: org.folder?.color ?? null,
        count: 1,
        id: org.folder?.id ?? null,
        name: org.folder?.name ?? "Sem pasta",
      });
    }

    if (org.tags.length === 0) {
      const existingUntagged = tagCounts.get("__none__");
      if (existingUntagged) {
        existingUntagged.count += 1;
      } else {
        tagCounts.set("__none__", {
          color: null,
          count: 1,
          id: null,
          name: "Sem etiqueta",
        });
      }
    } else {
      for (const tag of org.tags) {
        const existingTag = tagCounts.get(tag.id);
        if (existingTag) {
          existingTag.count += 1;
        } else {
          tagCounts.set(tag.id, {
            color: tag.color,
            count: 1,
            id: tag.id,
            name: tag.name,
          });
        }
      }
    }

    rows.push({
      completedAtLabel:
        typeof row.completedAt === "number"
          ? formatBrazilDateTimeFromUnix(row.completedAt)
          : "—",
      createdAtLabel: formatBrazilDateTimeFromUnix(row.createdAt),
      folderName: org.folder?.name ?? "Sem pasta",
      id: row.id,
      status: row.status,
      statusLabel: expired ? "Expirado" : STATUS_LABELS[row.status],
      tagNames: org.tags.map((tag) => tag.name),
      title: row.title,
    });
  }

  const sortBuckets = (buckets: Iterable<ReportVolumeBucket>) =>
    Array.from(buckets).sort((a, b) => {
      if (a.id === null && b.id !== null) return 1;
      if (a.id !== null && b.id === null) return -1;
      return b.count - a.count || a.name.localeCompare(b.name, "pt-BR");
    });

  const averageSigningSeconds =
    signingDurationCount > 0
      ? Math.round(signingDurationSum / signingDurationCount)
      : null;

  return {
    byFolder: sortBuckets(folderCounts.values()),
    byTag: sortBuckets(tagCounts.values()),
    dateRange: {
      from: from.trim(),
      to: to.trim(),
    },
    isAdminScope,
    rows,
    summary: {
      averageSigningLabel: formatAverageSigningDuration(averageSigningSeconds),
      averageSigningSeconds,
      completed,
      declinedOrExpired,
      pending,
      total: envelopeRows.length,
    },
  };
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function buildReportsCsv(rows: readonly ReportEnvelopeRow[]): string {
  const header = [
    "Título",
    "Status",
    "Pasta",
    "Etiquetas",
    "Data de criação",
    "Data de conclusão",
  ];
  const lines = [
    header.map(escapeCsvCell).join(","),
    ...rows.map((row) =>
      [
        row.title,
        row.statusLabel,
        row.folderName,
        row.tagNames.join("; "),
        row.createdAtLabel,
        row.completedAtLabel,
      ]
        .map(escapeCsvCell)
        .join(","),
    ),
  ];

  // UTF-8 BOM for seamless pt-BR accent rendering in Excel.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
