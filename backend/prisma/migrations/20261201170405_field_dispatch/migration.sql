-- CreateEnum
CREATE TYPE "TeamDutyStatus" AS ENUM ('OFF_DUTY', 'AVAILABLE', 'ON_TASK');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'NEARBY_ISSUE';

-- AlterTable
ALTER TABLE "teams" ADD COLUMN     "base_latitude" DOUBLE PRECISION,
ADD COLUMN     "base_longitude" DOUBLE PRECISION,
ADD COLUMN     "duty_changed_at" TIMESTAMPTZ(3),
ADD COLUMN     "duty_status" "TeamDutyStatus" NOT NULL DEFAULT 'OFF_DUTY',
ADD COLUMN     "last_latitude" DOUBLE PRECISION,
ADD COLUMN     "last_location_accuracy_m" REAL,
ADD COLUMN     "last_location_at" TIMESTAMPTZ(3),
ADD COLUMN     "last_longitude" DOUBLE PRECISION;

-- CreateIndex
CREATE INDEX "teams_department_id_duty_status_idx" ON "teams"("department_id", "duty_status");
