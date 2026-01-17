-- Add approval fields for forwarded tickets
-- When a forwarded ticket is in IN_REVIEW, both the original assignee and creator must approve before it can be completed

ALTER TABLE "tickets" 
ADD COLUMN IF NOT EXISTS "original_assignee_approved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "creator_approved" BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN "tickets"."original_assignee_approved" IS 'True when the original assignee (forwarder) has approved a forwarded ticket in IN_REVIEW';
COMMENT ON COLUMN "tickets"."creator_approved" IS 'True when the ticket creator has approved a forwarded ticket in IN_REVIEW';

