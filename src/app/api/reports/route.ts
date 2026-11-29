import { NextResponse } from "next/server";

import { requireVerifiedSenderSession } from "@/lib/auth/route-session";
import { getDb } from "@/lib/db/connection";
import { buildReportsCsv, getReportsDataForUser } from "@/lib/reports";

const noStore = { "cache-control": "private, no-store" };

export async function GET(request: Request) {
  const sessionResult = await requireVerifiedSenderSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  const format = url.searchParams.get("format");

  try {
    const report = await getReportsDataForUser(
      session.user.id,
      { from, to },
      getDb(),
    );

    if (format === "csv") {
      const csv = buildReportsCsv(report.rows);
      return new NextResponse(csv, {
        headers: {
          ...noStore,
          "content-disposition":
            'attachment; filename="relatorio-envelopes.csv"',
          "content-type": "text/csv; charset=utf-8",
        },
        status: 200,
      });
    }

    return NextResponse.json(report, { headers: noStore, status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Não foi possível gerar o relatório." },
      { headers: noStore, status: 500 },
    );
  }
}
