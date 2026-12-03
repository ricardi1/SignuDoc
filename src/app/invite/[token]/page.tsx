import type { Metadata } from "next";

import { InviteAcceptClient } from "@/components/invitations/InviteAcceptClient";
import { getAuthSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import { getPublicInvitationByToken } from "@/lib/workspace-invitations";

export const metadata: Metadata = {
  title: "Aceitar convite",
};

type InvitePageProps = {
  params: Promise<{ token: string }>;
};

export default async function InvitePage({ params }: InvitePageProps) {
  const { token } = await params;
  const [view, session] = await Promise.all([
    getPublicInvitationByToken(token, getDb()),
    getAuthSession(),
  ]);

  return (
    <InviteAcceptClient
      currentUser={
        session
          ? { email: session.user.email, name: session.user.name }
          : null
      }
      token={token}
      view={view}
    />
  );
}
