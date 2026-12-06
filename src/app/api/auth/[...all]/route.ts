import { toNextJsHandler } from "better-auth/next-js";

import { recordAdminAuditLog } from "@/lib/admin-audit";
import { getAuth } from "@/lib/auth/server";
import { rejectBots } from "@/lib/security/botid";
import { getClientIpAddress, getRequestPathname } from "@/lib/security/request";

type AuthHandlers = ReturnType<typeof toNextJsHandler>;

let cachedHandlers: AuthHandlers | null = null;

// Built on the first request rather than at import time, so that `next build`
// does not need a database or auth secret to collect page data.
function getHandlers(): AuthHandlers {
  cachedHandlers ??= toNextJsHandler(getAuth());

  return cachedHandlers;
}

export function DELETE(request: Request) {
  return getHandlers().DELETE(request);
}

export function GET(request: Request) {
  return getHandlers().GET(request);
}

export function PATCH(request: Request) {
  return getHandlers().PATCH(request);
}

export async function POST(request: Request) {
  // Sign-in, sign-up and the routes that send email are checked by BotID
  // first, where that is turned on.
  const botResponse = await rejectBots(request);
  if (botResponse) {
    return botResponse;
  }

  const pathname = getRequestPathname(request);
  const isEmailSignIn = pathname.endsWith("/sign-in/email");
  const response = await getHandlers().POST(request);

  if (isEmailSignIn) {
    const ipAddress = getClientIpAddress(request.headers);
    if (response.ok) {
      let userId: string | null = null;
      let userName: string | null = null;
      try {
        const cloned = (await response.clone().json()) as {
          user?: { email?: string; id?: string; name?: string };
        };
        userId = cloned.user?.id ?? null;
        userName = cloned.user?.name || cloned.user?.email || null;
      } catch {
        // Ignora parse se resposta não for JSON
      }
      void recordAdminAuditLog({
        action: "auth.login_succeeded",
        actorName: userName,
        actorUserId: userId,
        category: "security",
        ipAddress,
        resourceId: userId,
        resourceLabel: userName,
        resourceType: "session",
      });
    } else if (response.status === 401 || response.status === 403) {
      void recordAdminAuditLog({
        action: "auth.login_failed",
        actorName: "Visitante",
        actorRole: "anonymous",
        category: "security",
        ipAddress,
        metadata: { httpStatus: response.status },
        resourceLabel: "Tentativa de login por e-mail",
        resourceType: "session",
      });
    }
  }

  return response;
}

export function PUT(request: Request) {
  return getHandlers().PUT(request);
}
