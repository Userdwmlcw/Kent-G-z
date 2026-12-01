import type { Metadata } from "next";
import { CitizenPortal } from "@/features/citizen/citizen-portal";

export const metadata: Metadata = { title: "Sorun Bildir" };

export default function Page() {
  return <CitizenPortal />;
}
