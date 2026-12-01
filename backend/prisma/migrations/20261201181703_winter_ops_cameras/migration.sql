-- CreateEnum
CREATE TYPE "MobilityImpact" AS ENUM ('SLOWED', 'PEDESTRIAN_DIFFICULT', 'VEHICLE_DIFFICULT', 'BLOCKED');

-- CreateEnum
CREATE TYPE "ResolutionAction" AS ENUM ('SNOW_PLOWING', 'SALTING', 'GRITTING', 'SNOW_HAULING', 'ICICLE_REMOVAL', 'ROOF_SNOW_REMOVAL', 'SAFETY_CORDON', 'DRAIN_CLEARING');

-- CreateEnum
CREATE TYPE "CameraStreamType" AS ENUM ('HLS', 'MJPEG', 'SNAPSHOT', 'SIMULATED');

-- CreateEnum
CREATE TYPE "CameraStatus" AS ENUM ('ONLINE', 'OFFLINE', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "CameraCondition" AS ENUM ('CLEAR', 'SNOW_LIGHT', 'SNOW_HEAVY', 'ICE', 'ROOF_ICE', 'FLOOD', 'TRAFFIC_JAM', 'ACCIDENT', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReportChannel" ADD VALUE 'CAMERA';
ALTER TYPE "ReportChannel" ADD VALUE 'STAFF_OBSERVATION';

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "winter_ops" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "issues" ADD COLUMN     "mobility_impact" "MobilityImpact",
ADD COLUMN     "origin_channel" "ReportChannel" NOT NULL DEFAULT 'WEB',
ADD COLUMN     "resolution_actions" "ResolutionAction"[] DEFAULT ARRAY[]::"ResolutionAction"[];

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "camera_id" UUID,
ADD COLUMN     "mobility_impact" "MobilityImpact";

-- CreateTable
CREATE TABLE "cameras" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "heading_deg" SMALLINT,
    "neighbourhood_id" UUID,
    "department_id" UUID,
    "stream_type" "CameraStreamType" NOT NULL DEFAULT 'SNAPSHOT',
    "stream_url" VARCHAR(500),
    "simulation_profile" VARCHAR(32),
    "status" "CameraStatus" NOT NULL DEFAULT 'ONLINE',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_condition" "CameraCondition" NOT NULL DEFAULT 'CLEAR',
    "last_condition_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cameras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camera_observations" (
    "id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "observer_id" UUID NOT NULL,
    "condition" "CameraCondition" NOT NULL,
    "note" VARCHAR(500),
    "issue_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "camera_observations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cameras_code_key" ON "cameras"("code");

-- CreateIndex
CREATE INDEX "camera_observations_camera_id_created_at_idx" ON "camera_observations"("camera_id", "created_at");

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_neighbourhood_id_fkey" FOREIGN KEY ("neighbourhood_id") REFERENCES "neighbourhoods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cameras" ADD CONSTRAINT "cameras_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_observations" ADD CONSTRAINT "camera_observations_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_observations" ADD CONSTRAINT "camera_observations_observer_id_fkey" FOREIGN KEY ("observer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
