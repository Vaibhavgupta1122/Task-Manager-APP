-- ============================================
-- Clean Rebuild of Audit Logs Tables
-- ============================================
-- This migration drops both audit_logs and audit_logs_backup tables
-- and recreates them with clean, correct schemas
-- ============================================

-- Step 1: Drop all existing audit log tables and related objects
-- Drop triggers first (if tables exist)
DROP TRIGGER IF EXISTS audit_logs_prevent_deletion ON public.audit_logs;
DROP TRIGGER IF EXISTS audit_logs_prevent_update ON public.audit_logs;
DROP TRIGGER IF EXISTS audit_logs_backup_prevent_deletion ON public.audit_logs_backup;
DROP TRIGGER IF EXISTS audit_logs_backup_prevent_update ON public.audit_logs_backup;

-- Drop functions
DROP FUNCTION IF EXISTS public.prevent_audit_logs_deletion() CASCADE;
DROP FUNCTION IF EXISTS public.prevent_audit_logs_update() CASCADE;
DROP FUNCTION IF EXISTS public.prevent_audit_logs_backup_deletion() CASCADE;
DROP FUNCTION IF EXISTS public.prevent_audit_logs_backup_update() CASCADE;

-- Drop tables (CASCADE will handle dependencies)
DROP TABLE IF EXISTS public.audit_logs CASCADE;
DROP TABLE IF EXISTS public.audit_logs_backup CASCADE;

-- ============================================
-- Step 2: Create audit_logs_backup table (PRIMARY TABLE - used by routes)
-- ============================================
-- This is the table that the audit log routes read from
-- Schema: id, userId, ticketId, action, fieldName, oldValue, newValue, ipAddress, metadata, createdAt

CREATE TABLE IF NOT EXISTS public.audit_logs_backup (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT,
    "ticketId" TEXT,
    action TEXT NOT NULL,
    "fieldName" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "ipAddress" TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS audit_logs_backup_userId_idx ON public.audit_logs_backup("userId");
CREATE INDEX IF NOT EXISTS audit_logs_backup_ticketId_idx ON public.audit_logs_backup("ticketId");
CREATE INDEX IF NOT EXISTS audit_logs_backup_action_idx ON public.audit_logs_backup(action);
CREATE INDEX IF NOT EXISTS audit_logs_backup_createdAt_idx ON public.audit_logs_backup("createdAt" DESC);

-- Add comments
COMMENT ON TABLE public.audit_logs_backup IS 'Primary audit log table - immutable, append-only. All audit events are stored here.';
COMMENT ON COLUMN public.audit_logs_backup.id IS 'Unique identifier for the audit log entry';
COMMENT ON COLUMN public.audit_logs_backup."userId" IS 'ID of the user who performed the action (actor)';
COMMENT ON COLUMN public.audit_logs_backup."ticketId" IS 'ID of the ticket if the action is ticket-related';
COMMENT ON COLUMN public.audit_logs_backup.action IS 'Type of action performed (e.g., USER_LOGIN, TICKET_CREATED, TICKET_FORWARDED)';
COMMENT ON COLUMN public.audit_logs_backup."fieldName" IS 'Name of the field that was changed (if applicable)';
COMMENT ON COLUMN public.audit_logs_backup."oldValue" IS 'Previous value before change (if applicable)';
COMMENT ON COLUMN public.audit_logs_backup."newValue" IS 'New value after change (if applicable)';
COMMENT ON COLUMN public.audit_logs_backup."ipAddress" IS 'IP address of the client that performed the action';
COMMENT ON COLUMN public.audit_logs_backup.metadata IS 'Additional structured metadata as JSONB';
COMMENT ON COLUMN public.audit_logs_backup."createdAt" IS 'Timestamp when the audit log was created';

-- ============================================
-- Step 3: Create audit_logs table (NEW SCHEMA - for future use)
-- ============================================
-- This table uses the new schema structure
-- Can be used in the future when we migrate routes to use it

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    timestamp TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    action_type TEXT NOT NULL,
    action_description TEXT,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    entity_name TEXT,
    actor_id TEXT,
    actor_email TEXT,
    actor_role TEXT,
    actor_name TEXT,
    ip_address TEXT,
    user_agent TEXT,
    before_state JSONB,
    after_state JSONB,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS audit_logs_actor_id_idx ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS audit_logs_entity_type_entity_id_idx ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_logs_action_type_idx ON public.audit_logs(action_type);
CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_role_idx ON public.audit_logs(actor_role);

-- Add comments
COMMENT ON TABLE public.audit_logs IS 'New schema audit log table - immutable, append-only. For future migration.';
COMMENT ON COLUMN public.audit_logs.id IS 'Unique identifier for the audit log entry';
COMMENT ON COLUMN public.audit_logs.timestamp IS 'Canonical timestamp of the event';
COMMENT ON COLUMN public.audit_logs.action_type IS 'Type of action performed';
COMMENT ON COLUMN public.audit_logs.action_description IS 'Human-readable description of the action';
COMMENT ON COLUMN public.audit_logs.entity_type IS 'Type of entity (USER, TICKET, SYSTEM, etc.)';
COMMENT ON COLUMN public.audit_logs.entity_id IS 'ID of the entity being acted upon';
COMMENT ON COLUMN public.audit_logs.entity_name IS 'Name/title of the entity';
COMMENT ON COLUMN public.audit_logs.actor_id IS 'ID of the user who performed the action';
COMMENT ON COLUMN public.audit_logs.actor_email IS 'Email of the actor (denormalized)';
COMMENT ON COLUMN public.audit_logs.actor_role IS 'Role of the actor (denormalized)';
COMMENT ON COLUMN public.audit_logs.actor_name IS 'Name of the actor';
COMMENT ON COLUMN public.audit_logs.ip_address IS 'IP address of the client';
COMMENT ON COLUMN public.audit_logs.user_agent IS 'User agent string';
COMMENT ON COLUMN public.audit_logs.before_state IS 'State before the change (JSONB)';
COMMENT ON COLUMN public.audit_logs.after_state IS 'State after the change (JSONB)';
COMMENT ON COLUMN public.audit_logs.metadata IS 'Additional metadata (JSONB)';
COMMENT ON COLUMN public.audit_logs.created_at IS 'Timestamp when the log was created';

-- ============================================
-- Step 4: Create immutability triggers for audit_logs_backup
-- ============================================
-- Prevent deletion of audit logs
CREATE OR REPLACE FUNCTION public.prevent_audit_logs_backup_deletion()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be deleted. Attempted deletion of log ID: %', OLD.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Prevent updates of audit logs
CREATE OR REPLACE FUNCTION public.prevent_audit_logs_backup_update()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be updated. Attempted update of log ID: %', OLD.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create triggers
DROP TRIGGER IF EXISTS audit_logs_backup_prevent_deletion ON public.audit_logs_backup;
CREATE TRIGGER audit_logs_backup_prevent_deletion
    BEFORE DELETE ON public.audit_logs_backup
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_logs_backup_deletion();

DROP TRIGGER IF EXISTS audit_logs_backup_prevent_update ON public.audit_logs_backup;
CREATE TRIGGER audit_logs_backup_prevent_update
    BEFORE UPDATE ON public.audit_logs_backup
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_logs_backup_update();

-- ============================================
-- Step 5: Create immutability triggers for audit_logs (new schema)
-- ============================================
-- Prevent deletion of audit logs
CREATE OR REPLACE FUNCTION public.prevent_audit_logs_deletion()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be deleted. Attempted deletion of log ID: %', OLD.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Prevent updates of audit logs
CREATE OR REPLACE FUNCTION public.prevent_audit_logs_update()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be updated. Attempted update of log ID: %', OLD.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create triggers
DROP TRIGGER IF EXISTS audit_logs_prevent_deletion ON public.audit_logs;
CREATE TRIGGER audit_logs_prevent_deletion
    BEFORE DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_logs_deletion();

DROP TRIGGER IF EXISTS audit_logs_prevent_update ON public.audit_logs;
CREATE TRIGGER audit_logs_prevent_update
    BEFORE UPDATE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_audit_logs_update();

-- ============================================
-- COMPLETE
-- ============================================
-- Both audit_logs and audit_logs_backup tables have been recreated with clean schemas
-- audit_logs_backup is the PRIMARY table used by routes
-- audit_logs is the NEW schema table for future migration
-- Both tables have immutability triggers to prevent deletion/updates
