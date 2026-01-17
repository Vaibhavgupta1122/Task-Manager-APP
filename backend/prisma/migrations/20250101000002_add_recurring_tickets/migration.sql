-- CreateEnum for RecurrenceType
DO $$ BEGIN
    CREATE TYPE "RecurrenceType" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum for RecurringTicketStatus
DO $$ BEGIN
    CREATE TYPE "RecurringTicketStatus" AS ENUM ('ACTIVE', 'PAUSED', 'STOPPED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable for recurring_tickets
CREATE TABLE IF NOT EXISTS "recurring_tickets" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_template_id" TEXT NOT NULL,
    "template_data" JSONB, -- Store ticket template data as JSON
    "recurrence_type" "RecurrenceType" NOT NULL,
    "interval_value" INTEGER NOT NULL DEFAULT 1,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3),
    "max_occurrences" INTEGER,
    "next_run_at" TIMESTAMP(3) NOT NULL,
    "status" "RecurringTicketStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "occurrence_count" INTEGER NOT NULL DEFAULT 0,
    "last_run_at" TIMESTAMP(3),
    "time_of_day" TIME,
    "custom_days_of_week" INTEGER[],
    "custom_day_of_month" INTEGER,
    
    CONSTRAINT "recurring_tickets_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Add column to tickets table to link to recurring template (optional, for tracking)
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "recurring_ticket_id" TEXT;
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "is_recurring_instance" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "recurring_tickets_ticket_template_id_idx" ON "recurring_tickets"("ticket_template_id");
CREATE INDEX IF NOT EXISTS "recurring_tickets_status_idx" ON "recurring_tickets"("status");
CREATE INDEX IF NOT EXISTS "recurring_tickets_next_run_at_idx" ON "recurring_tickets"("next_run_at");
CREATE INDEX IF NOT EXISTS "recurring_tickets_created_by_id_idx" ON "recurring_tickets"("created_by_id");
CREATE INDEX IF NOT EXISTS "tickets_recurring_ticket_id_idx" ON "tickets"("recurring_ticket_id");
CREATE INDEX IF NOT EXISTS "tickets_is_recurring_instance_idx" ON "tickets"("is_recurring_instance");

-- AddForeignKey (optional - for tracking which tickets were generated from recurring templates)
-- Note: We don't add a foreign key constraint because ticket_template_id might reference a deleted ticket
-- This allows flexibility in the template pattern

