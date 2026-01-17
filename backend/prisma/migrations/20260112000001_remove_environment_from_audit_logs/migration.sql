-- Remove environment column from audit_logs
-- This supports unified audit logging across all deployments
-- All environments now share the same audit log database without differentiation

-- Make environment column nullable first (in case there are existing NOT NULL constraints)
ALTER TABLE audit_logs ALTER COLUMN environment DROP NOT NULL;

-- Drop the environment column entirely
ALTER TABLE audit_logs DROP COLUMN IF EXISTS environment;

-- Update table comment
COMMENT ON TABLE audit_logs IS 'Unified audit logs across all deployments. No environment differentiation. Access control enforced at API level (CEO-only).';
