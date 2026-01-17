-- Migration: Remove password column from public.users
-- Passwords are now managed exclusively by Supabase Auth (auth.users)
-- This migration should be run AFTER migrating existing users to auth.users

-- ⚠️ IMPORTANT: 
-- 1. Run the migration script (migrate_users_to_supabase_auth.py) FIRST
-- 2. Verify all users can log in via Supabase Auth
-- 3. Then run this migration to remove the password column

-- Drop password column from users table
ALTER TABLE "users" DROP COLUMN IF EXISTS "password";

-- Add comment for documentation
COMMENT ON TABLE "users" IS 'User profiles synced from auth.users. Passwords are managed by Supabase Auth.';

