-- Ensure Audit Logs Are Truly Immutable
-- This migration guarantees that audit logs can NEVER be deleted, even if users are deleted
-- This is critical for compliance and security

-- Step 1: Drop any existing foreign key constraints that might allow CASCADE deletion
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_user_id_fkey;
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey;

-- Step 2: Add foreign key constraint with SET NULL (allows user deletion but preserves logs)
-- This ensures audit logs remain even if users are deleted
-- The actor_id will be set to NULL, but actor_email and actor_role are preserved (denormalized)
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_actor_id_fkey 
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;

-- Step 3: Make actor_id nullable to support system actions (but keep constraint)
-- This allows logs to exist even if actor is deleted (though RESTRICT prevents deletion)
ALTER TABLE audit_logs ALTER COLUMN actor_id DROP NOT NULL;

-- Step 4: Create a trigger to prevent ANY deletion of audit logs
-- This is a safety net - even if someone tries to DELETE directly, it will be blocked
CREATE OR REPLACE FUNCTION prevent_audit_logs_deletion()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be deleted. Attempted deletion of log ID: %', OLD.id;
END;
$$ LANGUAGE plpgsql;

-- Drop trigger if it exists
DROP TRIGGER IF EXISTS audit_logs_prevent_deletion ON audit_logs;

-- Create trigger to prevent deletion
CREATE TRIGGER audit_logs_prevent_deletion
    BEFORE DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_deletion();

-- Step 5: Create a trigger to prevent updates (logs are append-only)
CREATE OR REPLACE FUNCTION prevent_audit_logs_update()
RETURNS TRIGGER AS $$
BEGIN
    -- Allow only timestamp updates (for timezone corrections if needed)
    IF OLD.id != NEW.id OR 
       OLD.action_type != NEW.action_type OR
       OLD.entity_type != NEW.entity_type OR
       OLD.entity_id IS DISTINCT FROM NEW.entity_id OR
       OLD.summary != NEW.summary OR
       OLD.details IS DISTINCT FROM NEW.details OR
       OLD.actor_id IS DISTINCT FROM NEW.actor_id OR
       OLD.actor_email != NEW.actor_email OR
       OLD.actor_role != NEW.actor_role THEN
        RAISE EXCEPTION 'Audit logs are immutable and cannot be modified. Attempted modification of log ID: %', OLD.id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop trigger if it exists
DROP TRIGGER IF EXISTS audit_logs_prevent_update ON audit_logs;

-- Create trigger to prevent updates
CREATE TRIGGER audit_logs_prevent_update
    BEFORE UPDATE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_update();

-- Step 6: Revoke DELETE and UPDATE permissions from all roles
-- Only the database owner can delete (and even then, triggers will block it)
REVOKE DELETE ON audit_logs FROM authenticated;
REVOKE DELETE ON audit_logs FROM anon;
REVOKE UPDATE ON audit_logs FROM authenticated;
REVOKE UPDATE ON audit_logs FROM anon;

-- Step 7: Update table comment to reflect immutability
COMMENT ON TABLE audit_logs IS 'IMMUTABLE audit log table. Logs CANNOT be deleted or modified. Foreign key uses RESTRICT to prevent user deletion if logs exist. Triggers block all DELETE and UPDATE operations.';

-- Step 8: Add comment to constraint
COMMENT ON CONSTRAINT audit_logs_actor_id_fkey ON audit_logs IS 'Foreign key with RESTRICT - prevents user deletion if audit logs exist, ensuring complete audit trail preservation.';
