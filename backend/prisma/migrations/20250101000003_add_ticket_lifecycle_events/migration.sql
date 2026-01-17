-- CreateTicketLifecycleEvents
-- Create table for immutable ticket lifecycle event tracking

CREATE TABLE IF NOT EXISTS "ticket_lifecycle_events" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "old_status" TEXT,
    "new_status" TEXT,
    "old_assignee_id" TEXT,
    "new_assignee_id" TEXT,
    "old_department_id" TEXT,
    "new_department_id" TEXT,
    "old_priority" TEXT,
    "new_priority" TEXT,
    "reason" TEXT,
    "metadata" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ticket_lifecycle_events_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ticket_lifecycle_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Create indexes for efficient querying
CREATE INDEX IF NOT EXISTS "ticket_lifecycle_events_ticket_id_idx" ON "ticket_lifecycle_events"("ticket_id");
CREATE INDEX IF NOT EXISTS "ticket_lifecycle_events_user_id_idx" ON "ticket_lifecycle_events"("user_id");
CREATE INDEX IF NOT EXISTS "ticket_lifecycle_events_event_type_idx" ON "ticket_lifecycle_events"("event_type");
CREATE INDEX IF NOT EXISTS "ticket_lifecycle_events_created_at_idx" ON "ticket_lifecycle_events"("created_at");

-- Update Status enum to include new statuses (if not already present)
-- Note: This assumes the enum already exists. If adding new values fails, they may already be present.
DO $$ 
BEGIN
    -- Add new status values if they don't exist
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'OPEN' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Status')) THEN
        ALTER TYPE "Status" ADD VALUE 'OPEN';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'WAITING' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Status')) THEN
        ALTER TYPE "Status" ADD VALUE 'WAITING';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'ON_HOLD' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Status')) THEN
        ALTER TYPE "Status" ADD VALUE 'ON_HOLD';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'RESOLVED' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Status')) THEN
        ALTER TYPE "Status" ADD VALUE 'RESOLVED';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'CLOSED' AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Status')) THEN
        ALTER TYPE "Status" ADD VALUE 'CLOSED';
    END IF;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

