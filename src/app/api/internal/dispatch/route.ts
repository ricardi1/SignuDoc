import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { getDb } from "@/lib/db/connection";
import { drainQueuedEnvelopes } from "@/lib/dispatch-queue";
import { runEnvelopeSchedule } from "@/lib/envelope-schedule";
import {
  recordCronJobHeartbeat,
  runOperationalHealthChecks,
} from "@/lib/operational-alerts";
import { identifyRetentionCaller } from "@/lib/retention-job";
import { logRouteError } from "@/lib/security/logging";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";
import { readEnv } from "@/lib/utils/env";
import { drainWorkspaceWebhookRetries } from "@/lib/webhooks";

function sha256Digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function authorizeProductionCron(
  authorizationHeader: string | null,
): "authorized" | "missing_secret" | "denied" {
  const cronSecret = readEnv(process.env, "CRON_SECRET");
  if (!cronSecret) {
    return "missing_secret";
  }

  const presented = /^Bearer (.+)$/.exec(authorizationHeader ?? "")?.[1];
  if (!presented) {
    return "denied";
  }

  return timingSafeEqual(sha256Digest(presented), sha256Digest(cronSecret))
    ? "authorized"
    : "denied";
}

async function handle(request: Request) {
  let caller: "anonymous" | "authorized" | "denied";

  if (process.env.NODE_ENV === "production") {
    const authResult = authorizeProductionCron(
      request.headers.get("authorization"),
    );
    if (authResult === "missing_secret") {
      return NextResponse.json(
        { error: "CRON_SECRET não configurado no ambiente de produção." },
        { status: 503 },
      );
    }
    if (authResult === "denied") {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }
    caller = "authorized";
  } else {
    caller = identifyRetentionCaller(request.headers.get("authorization"));
    if (caller === "denied") {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }
  }

  try {
    if (caller === "anonymous") {
      const ration = await consumeRateLimit({
        key: "job:dispatch",
        limit: 1,
        windowMs: 60 * 1000,
      });
      if (!ration.allowed) {
        return new NextResponse(null, { status: 204 });
      }
    }

    const database = getDb();
    const summary = await drainQueuedEnvelopes();
    await recordCronJobHeartbeat(
      "dispatch_queue",
      "ok",
      summary as unknown as Record<string, unknown>,
      database,
    );

    const schedule = await runEnvelopeSchedule({ database }).catch(() => null);
    await recordCronJobHeartbeat(
      "reminders_expiration",
      schedule ? "ok" : "error",
      (schedule ?? {}) as unknown as Record<string, unknown>,
      database,
    );

    const webhookRetries = await drainWorkspaceWebhookRetries(database);
    const healthChecks = await runOperationalHealthChecks(database);

    return caller === "authorized"
      ? NextResponse.json(
          { ...summary, healthChecks, schedule, webhookRetries },
          { status: 200 },
        )
      : new NextResponse(null, { status: 204 });
  } catch (error) {
    logRouteError(error, {
      category: "dispatch_cron_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Draining queued envelopes failed.",
      path: getRequestPathname(request),
    });

    return new NextResponse(null, { status: 500 });
  }
}

export function GET(request: Request) {
  return handle(request);
}

export function POST(request: Request) {
  return handle(request);
}
