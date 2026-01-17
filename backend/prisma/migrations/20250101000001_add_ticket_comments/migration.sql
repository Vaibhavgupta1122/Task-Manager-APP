-- Ticket Comments table (for contextual comments on forward/reopen actions)
CREATE TABLE IF NOT EXISTS "ticket_comments" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticket_id" TEXT NOT NULL,
    "comment_text" TEXT NOT NULL,
    "action_type" TEXT NOT NULL CHECK ("action_type" IN ('FORWARDED', 'REOPENED')),
    "from_user_id" TEXT NOT NULL,
    "to_user_id" TEXT,
    "from_department" TEXT,
    "to_department" TEXT,
    "previous_status" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ticket_comments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE,
    CONSTRAINT "ticket_comments_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "users"("id"),
    CONSTRAINT "ticket_comments_to_user_id_fkey" FOREIGN KEY ("to_user_id") REFERENCES "users"("id")
);

CREATE INDEX IF NOT EXISTS "ticket_comments_ticket_id_idx" ON "ticket_comments"("ticket_id");
CREATE INDEX IF NOT EXISTS "ticket_comments_action_type_idx" ON "ticket_comments"("action_type");
CREATE INDEX IF NOT EXISTS "ticket_comments_created_at_idx" ON "ticket_comments"("created_at");

