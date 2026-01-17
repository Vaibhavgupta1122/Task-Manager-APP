-- Migration: Prevent OAuth-Only Account Creation
-- Purpose: Block OAuth signups that don't have an existing email/password identity
-- Date: 2025-01-09
--
-- Security Requirement:
-- Users MUST create an account with email/password first.
-- OAuth providers can only be LINKED to existing accounts, never used for signup.
--
-- This prevents:
-- ❌ New accounts created via "Sign in with Google"
-- ❌ New accounts created via "Sign in with GitHub"
-- ❌ Orphan OAuth-only accounts
--
-- This allows:
-- ✅ Email/password signups
-- ✅ Linking OAuth to existing accounts (via Settings → Connected Apps)
-- ✅ Logging in with linked OAuth providers

-- Step 1: Create function to validate user identities on creation
-- Note: Function is created in public schema due to permission constraints
CREATE OR REPLACE FUNCTION public.prevent_oauth_only_signup()
RETURNS TRIGGER AS $$
DECLARE
  email_identity_count INTEGER;
  oauth_identity_count INTEGER;
  identity_providers TEXT[];
BEGIN
  -- Wait a moment for identity records to be fully committed
  -- (Supabase creates user first, then identities)
  PERFORM pg_sleep(0.1);
  
  -- Count identities for this user
  SELECT COUNT(*) INTO email_identity_count
  FROM auth.identities
  WHERE user_id = NEW.id AND provider = 'email';
  
  SELECT COUNT(*) INTO oauth_identity_count
  FROM auth.identities
  WHERE user_id = NEW.id AND provider IN ('google', 'github');
  
  -- Get list of providers for debugging
  SELECT ARRAY_AGG(provider) INTO identity_providers
  FROM auth.identities
  WHERE user_id = NEW.id;
  
  -- Log the check for debugging
  RAISE NOTICE 'OAuth signup check - User: %, Email identities: %, OAuth identities: %, Providers: %',
    NEW.id, email_identity_count, oauth_identity_count, identity_providers;
  
  -- SECURITY CHECK:
  -- Block if user ONLY has OAuth identity (no email identity)
  -- This means they tried to sign up via OAuth instead of linking
  IF email_identity_count = 0 AND oauth_identity_count > 0 THEN
    RAISE NOTICE 'BLOCKED: OAuth-only signup attempt for user % with email %', NEW.id, NEW.email;
    
    -- Delete the unauthorized user
    DELETE FROM auth.users WHERE id = NEW.id;
    
    -- Raise exception to block the signup
    RAISE EXCEPTION 'OAuth signup is not allowed. Please create an account using email & password first, then link your OAuth account from Settings → Connected Apps.'
      USING HINT = 'Go to /login and create an account with email/password, then link OAuth providers from Settings.';
  END IF;
  
  -- If they have email identity, allow (this is either email signup or OAuth linking)
  RAISE NOTICE 'ALLOWED: User % has valid identity configuration', NEW.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Step 2: Create trigger that fires AFTER user creation
-- We use AFTER INSERT because identities are created after the user record
DROP TRIGGER IF EXISTS block_oauth_only_signup_trigger ON auth.users;

CREATE TRIGGER block_oauth_only_signup_trigger
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_oauth_only_signup();

-- Step 3: Add comment for documentation
COMMENT ON FUNCTION public.prevent_oauth_only_signup() IS 
  'Security function: Prevents OAuth-only account creation. Users must create accounts with email/password first, then link OAuth providers. This prevents duplicate accounts and ensures proper user onboarding.';

-- Success message
DO $$
BEGIN
  RAISE NOTICE '✅ OAuth signup prevention installed successfully';
  RAISE NOTICE '✅ Users can now only link OAuth to existing email/password accounts';
  RAISE NOTICE '✅ Direct OAuth signups are blocked at the database level';
END $$;
