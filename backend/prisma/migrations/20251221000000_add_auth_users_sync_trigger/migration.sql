-- Migration: Add trigger to sync auth.users → public.users
-- This ensures that when a user is created in auth.users (via Supabase Auth),
-- a corresponding record is automatically created in public.users
--
-- IMPORTANT: This must be run with superuser privileges (service role key)
-- In Supabase SQL Editor, make sure you're using the service role or have granted permissions

-- Grant necessary permissions (run this first if you get permission errors)
-- GRANT USAGE ON SCHEMA auth TO postgres;
-- GRANT SELECT, INSERT, UPDATE ON auth.users TO postgres;

-- Create function to handle new user creation
-- SECURITY DEFINER allows the function to run with the privileges of the function owner
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER 
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO public.users (
    id, 
    email, 
    "firstName",
    "lastName",
    "employeeId",
    site,
    "createdAt",
    "updatedAt"
  )
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'firstName', ''),
    COALESCE(NEW.raw_user_meta_data->>'lastName', ''),
    COALESCE(NEW.raw_user_meta_data->>'employeeId', 'EMP-' || SUBSTRING(NEW.id::text, 1, 8)),
    COALESCE(NEW.raw_user_meta_data->>'site', 'HQ'),
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO NOTHING;
  
  RETURN NEW;
END;
$$;

-- Grant execute permission on the function
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO postgres, authenticated, anon;

-- Create trigger that fires after a new user is inserted into auth.users
-- Note: Creating triggers on auth.users requires superuser privileges
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Add comment for documentation
COMMENT ON FUNCTION public.handle_new_user() IS 'Automatically syncs new auth.users to public.users table';
COMMENT ON TRIGGER on_auth_user_created ON auth.users IS 'Triggers after user creation in auth.users to sync to public.users';

