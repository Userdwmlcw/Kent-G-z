import type { Metadata } from "next";
import { CityHealthReportPage } from "@/features/report/city-health-report";

export const metadata: Metadata = { title: "Kent Sağlığı Raporu" };

export default function Page() {
  return <CityHealthReportPage />;
}
