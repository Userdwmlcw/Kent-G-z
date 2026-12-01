import type { Metadata } from "next";
import { CameraCenter } from "@/features/cameras/camera-center";

export const metadata: Metadata = { title: "Kamera İzleme Merkezi" };

export default function Page() {
  return <CameraCenter />;
}
