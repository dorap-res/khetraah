import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  SESSION_COOKIE_NAME,
  verifySessionCookieValue,
} from "@/lib/session";

export default async function RootRedirectPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionCookieValue(token);

  if (!session) {
    redirect("/start");
  }
  if (session.role === "OPS") {
    redirect("/ops/compliance");
  }
  redirect("/home");
}
