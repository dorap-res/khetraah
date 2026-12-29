import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { WeatherProvider } from "@/components/Weather";
import { ChatSession } from "@/components/ChatSession";
import { FarmerShell } from "@/components/FarmerShell";
import { SessionProvider } from "@/components/SessionContext";
import { SESSION_COOKIE_NAME, verifySessionCookieValue } from "@/lib/session";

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

  if (session.role === "OPS") redirect("/ops/compliance");
  return (
    <SessionProvider initialSession={session}>
      <ChatSession key={session.actor_id}>
        <WeatherProvider>
          <FarmerShell>{children}</FarmerShell>
        </WeatherProvider>
      </ChatSession>
    </SessionProvider>
  );
}
