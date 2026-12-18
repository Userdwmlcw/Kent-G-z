import { Redirect } from "expo-router";
import { homeForRole, useSession } from "@/lib/session";

export default function Index() {
  const session = useSession();
  return <Redirect href={session ? homeForRole(session.user.role) : "/giris"} />;
}
