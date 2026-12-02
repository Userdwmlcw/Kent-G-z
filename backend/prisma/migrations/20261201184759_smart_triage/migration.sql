-- AlterTable
ALTER TABLE "issues" ADD COLUMN     "urgency_score" SMALLINT;

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "ai_signals" JSONB,
ADD COLUMN     "ai_urgency" SMALLINT;
