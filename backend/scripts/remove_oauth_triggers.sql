-- ============================================
-- Remove OAuth-Related Database Triggers
-- ============================================
-- This script removes database triggers and functions
-- that were used to prevent OAuth-only signups
-- Since OAuth functionality has been removed from the app,
-- these triggers are no longer needed
-- ============================================

-- Drop the trigger
DROP TRIGGER IF EXISTS block_oauth_only_signup_trigger ON auth.users;

-- Drop the function
DROP FUNCTION IF EXISTS public.prevent_oauth_only_signup();

-- Success message
DO $$
BEGIN
  RAISE NOTICE '✅ OAuth-related triggers and functions have been removed';
  RAISE NOTICE 'ℹ️ OAuth functionality is no longer available in the application';
END $$;
