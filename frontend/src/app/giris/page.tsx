import type { Metadata } from "next";
import { LoginScreen } from "@/features/auth/login-screen";

export const metadata: Metadata = { title: "Giriş" };

export default function Page() {
  return <LoginScreen />;
}
