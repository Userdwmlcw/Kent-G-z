import type { Metadata } from "next";
import { FieldApp } from "@/features/field/field-app";

export const metadata: Metadata = { title: "Saha Görevleri" };

export default function Page() {
  return <FieldApp />;
}
