import type { Metadata } from "next";
import { DroneCenter } from "@/features/drones/drone-center";

export const metadata: Metadata = { title: "Drone Gözetim Merkezi" };

export default function Page() {
  return <DroneCenter />;
}
