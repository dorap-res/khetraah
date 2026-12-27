import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { OpsShell } from "@/components/OpsShell";
import { SessionProvider } from "@/components/SessionContext";
import {
  SESSION_COOKIE_NAME,
  verifySessionCookieValue,
} from "@/lib/session";

export default async function OpsGroupLayout({
  children,
}: {
  children: ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionCookieValue(token);

  if (!session) {
    redirect("/start?reason=auth_required&next=/ops/compliance");
  }
  if (session.role !== "OPS") {
    redirect("/home?notice=ops_restricted");
  }

  return (
    <SessionProvider initialSession={session}>
      <OpsShell>{children}</OpsShell>
    </SessionProvider>
  );
}
