import type { Metadata } from "next";
import { CommandCenter } from "@/features/command/command-center";

export const metadata: Metadata = { title: "Komuta ve Kontrol" };

export default function Page() {
  return <CommandCenter />;
}
