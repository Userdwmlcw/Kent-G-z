import type { Metadata } from "next";
import { WasteCenter } from "@/features/waste/waste-center";

export const metadata: Metadata = { title: "Akıllı Atık Yönetimi" };

export default function Page() {
  return <WasteCenter />;
}
