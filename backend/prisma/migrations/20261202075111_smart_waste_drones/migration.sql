-- CreateEnum
CREATE TYPE "ContainerType" AS ENUM ('DOMESTIC', 'RECYCLING', 'GLASS', 'UNDERGROUND');

-- CreateEnum
CREATE TYPE "ReadingSource" AS ENUM ('SENSOR', 'MANUAL', 'DRONE');

-- CreateEnum
CREATE TYPE "DroneStatus" AS ENUM ('IDLE', 'IN_FLIGHT', 'CHARGING', 'MAINTENANCE', 'OFFLINE');

-- CreateEnum
CREATE TYPE "MissionStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'ABORTED');

-- CreateEnum
CREATE TYPE "MissionPurpose" AS ENUM ('WINTER_SURVEY', 'WASTE_SURVEY', 'TRAFFIC', 'FLOOD', 'GENERAL');

-- CreateEnum
CREATE TYPE "DetectionType" AS ENUM ('SNOW_ACCUMULATION', 'ROAD_BLOCKED_SNOW', 'ICE', 'ROOF_ICE', 'LITTERING', 'ILLEGAL_DUMPING', 'CONTAINER_OVERFLOW', 'FLOOD', 'ROAD_DAMAGE', 'FALLEN_TREE', 'TRAFFIC_CONGESTION');

-- CreateEnum
CREATE TYPE "DetectionStatus" AS ENUM ('PENDING_REVIEW', 'CONFIRMED', 'DISMISSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReportChannel" ADD VALUE 'IOT_SENSOR';
ALTER TYPE "ReportChannel" ADD VALUE 'DRONE';

-- CreateTable
CREATE TABLE "waste_containers" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "sensor_id" VARCHAR(64),
    "address" VARCHAR(255),
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "neighbourhood_id" UUID,
    "type" "ContainerType" NOT NULL DEFAULT 'DOMESTIC',
    "capacity_liters" INTEGER NOT NULL DEFAULT 770,
    "full_threshold" SMALLINT NOT NULL DEFAULT 85,
    "near_full_threshold" SMALLINT NOT NULL DEFAULT 70,
    "fill_percent" SMALLINT NOT NULL DEFAULT 0,
    "temperature_c" REAL,
    "battery_percent" SMALLINT,
    "fill_rate_per_hour" REAL,
    "predicted_full_at" TIMESTAMPTZ(3),
    "last_reading_at" TIMESTAMPTZ(3),
    "last_emptied_at" TIMESTAMPTZ(3),
    "active_issue_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "waste_containers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "container_readings" (
    "id" UUID NOT NULL,
    "container_id" UUID NOT NULL,
    "fill_percent" SMALLINT NOT NULL,
    "temperature_c" REAL,
    "battery_percent" SMALLINT,
    "source" "ReadingSource" NOT NULL DEFAULT 'SENSOR',
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "container_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drones" (
    "id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "model" VARCHAR(120),
    "department_id" UUID,
    "status" "DroneStatus" NOT NULL DEFAULT 'IDLE',
    "battery_percent" SMALLINT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "altitude_m" REAL,
    "heading_deg" SMALLINT,
    "base_latitude" DOUBLE PRECISION NOT NULL,
    "base_longitude" DOUBLE PRECISION NOT NULL,
    "last_telemetry_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "drones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drone_missions" (
    "id" UUID NOT NULL,
    "drone_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "purpose" "MissionPurpose" NOT NULL DEFAULT 'GENERAL',
    "waypoints" JSONB NOT NULL,
    "status" "MissionStatus" NOT NULL DEFAULT 'PLANNED',
    "created_by_id" UUID,
    "started_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drone_missions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drone_detections" (
    "id" UUID NOT NULL,
    "drone_id" UUID NOT NULL,
    "mission_id" UUID,
    "type" "DetectionType" NOT NULL,
    "confidence" REAL NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "altitude_m" REAL,
    "note" VARCHAR(500),
    "image_key" VARCHAR(255),
    "status" "DetectionStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "issue_id" UUID,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "auto_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "detected_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drone_detections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "waste_containers_code_key" ON "waste_containers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "waste_containers_sensor_id_key" ON "waste_containers"("sensor_id");

-- CreateIndex
CREATE UNIQUE INDEX "waste_containers_active_issue_id_key" ON "waste_containers"("active_issue_id");

-- CreateIndex
CREATE INDEX "waste_containers_fill_percent_idx" ON "waste_containers"("fill_percent");

-- CreateIndex
CREATE INDEX "container_readings_container_id_recorded_at_idx" ON "container_readings"("container_id", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "container_readings_container_id_recorded_at_key" ON "container_readings"("container_id", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "drones_code_key" ON "drones"("code");

-- CreateIndex
CREATE INDEX "drone_missions_drone_id_status_idx" ON "drone_missions"("drone_id", "status");

-- CreateIndex
CREATE INDEX "drone_detections_status_detected_at_idx" ON "drone_detections"("status", "detected_at");

-- AddForeignKey
ALTER TABLE "waste_containers" ADD CONSTRAINT "waste_containers_neighbourhood_id_fkey" FOREIGN KEY ("neighbourhood_id") REFERENCES "neighbourhoods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waste_containers" ADD CONSTRAINT "waste_containers_active_issue_id_fkey" FOREIGN KEY ("active_issue_id") REFERENCES "issues"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "container_readings" ADD CONSTRAINT "container_readings_container_id_fkey" FOREIGN KEY ("container_id") REFERENCES "waste_containers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drones" ADD CONSTRAINT "drones_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drone_missions" ADD CONSTRAINT "drone_missions_drone_id_fkey" FOREIGN KEY ("drone_id") REFERENCES "drones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drone_missions" ADD CONSTRAINT "drone_missions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drone_detections" ADD CONSTRAINT "drone_detections_drone_id_fkey" FOREIGN KEY ("drone_id") REFERENCES "drones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drone_detections" ADD CONSTRAINT "drone_detections_mission_id_fkey" FOREIGN KEY ("mission_id") REFERENCES "drone_missions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drone_detections" ADD CONSTRAINT "drone_detections_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "issues"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drone_detections" ADD CONSTRAINT "drone_detections_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
