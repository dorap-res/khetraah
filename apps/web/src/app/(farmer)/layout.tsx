import { LocaleProvider } from "@/lib/i18n/LocaleProvider";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { FarmerShell } from "@/components/FarmerShell";
import { SessionProvider } from "@/components/SessionContext";
import {
  SESSION_COOKIE_NAME,
  verifySessionCookieValue,
} from "@/lib/session";

export default async function FarmerGroupLayout({
  children,
}: {
  children: ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionCookieValue(token);

  if (!session) {
    redirect("/start?reason=auth_required");
  }

  return (
    <SessionProvider initialSession={session}>
      <LocaleProvider>
        <FarmerShell>{children}</FarmerShell>
      </LocaleProvider>
    </SessionProvider>
  );
}
