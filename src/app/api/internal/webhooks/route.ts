import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { drainQueuedEnvelopes } from "@/lib/dispatch-queue";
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
import { drainWebhookDeliveries } from "@/lib/webhooks/deliver";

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

// Sends webhook deliveries that are due for another try. Vercel's cron
// calls this once a day (see vercel.json), which is as often as Hobby
// allows; on Pro it can be every few minutes. Most tries never wait for
// it: they go out right after the change, or with the next request.
//
// It takes the same secret as the cleanup job. With none configured, an
// anonymous caller may run it once a minute and learns nothing: it only
// sends what was due anyway.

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
        key: "job:webhooks",
        limit: 1,
        windowMs: 60 * 1000,
      });

      if (!ration.allowed) {
        return new NextResponse(null, { status: 204 });
      }
    }

    const [webhooks, workspaceRetries, dispatch, healthChecks] = await Promise.all([
      drainWebhookDeliveries({ maxBatches: 8 }),
      drainWorkspaceWebhookRetries(),
      drainQueuedEnvelopes(),
      runOperationalHealthChecks(),
    ]);
    await recordCronJobHeartbeat(
      "dispatch_queue",
      "ok",
      dispatch as unknown as Record<string, unknown>,
    );

    return caller === "authorized"
      ? NextResponse.json({
          ...webhooks,
          dispatch,
          healthChecks,
          workspaceRetries,
        })
      : new NextResponse(null, { status: 204 });
  } catch (error) {
    logRouteError(error, {
      category: "webhook_drain_failure",
      ipAddress: getClientIpAddress(request.headers),
      message: "Sending webhook deliveries failed.",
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
