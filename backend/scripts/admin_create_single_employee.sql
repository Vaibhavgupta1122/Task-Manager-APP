-- ============================================
-- ADMIN: Create Single Employee Profile
-- ============================================
-- Quick script to create one employee profile
-- for an existing Supabase user
-- ============================================

-- INSTRUCTIONS:
-- 1. Replace ALL_CAPS placeholders below
-- 2. Run in Supabase SQL Editor
-- 3. Employee can then login with email/password
-- ============================================

DO $$
DECLARE
    v_user_id TEXT;                                -- User ID as TEXT (matches public.users.id type)
    v_email TEXT := 'EMPLOYEE_EMAIL@company.com';  -- ← CHANGE THIS
    v_first_name TEXT := 'FIRST_NAME';             -- ← CHANGE THIS
    v_last_name TEXT := 'LAST_NAME';               -- ← CHANGE THIS
    v_employee_id TEXT := 'EMP001';                -- ← CHANGE THIS (must be unique)
    v_department TEXT := 'Engineering';            -- ← CHANGE THIS
    v_job_title TEXT := 'Software Engineer';       -- ← CHANGE THIS
    v_role TEXT := 'employee';                     -- ← CHANGE THIS (employee/manager/admin/ceo)
    v_manager_id TEXT := NULL;                     -- ← OPTIONAL: Set manager's user ID (as TEXT)
BEGIN
    -- Find or verify Supabase user (cast UUID to TEXT)
    SELECT id::text INTO v_user_id
    FROM auth.users
    WHERE email = v_email;
    
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION '❌ User with email % not found in Supabase auth. Admin must create Supabase account first.', v_email;
    END IF;
    
    RAISE NOTICE '✅ Found Supabase user: % (%)', v_email, v_user_id;
    
    -- Check if profile already exists
    IF EXISTS (SELECT 1 FROM public.users WHERE id = v_user_id) THEN
        RAISE NOTICE '⚠️  Employee profile already exists!';
        RAISE NOTICE 'Existing profile:';
        RAISE NOTICE '%', (
            SELECT json_build_object(
                'id', id,
                'email', email,
                'name', "firstName" || ' ' || "lastName",
                'employeeId', "employeeId",
                'department', department,
                'role', role,
                'isActive', "isActive"
            )
            FROM public.users 
            WHERE id = v_user_id
        );
        RETURN;
    END IF;
    
    -- Create employee profile
    INSERT INTO public.users (
        id,
        email,
        "firstName",
        "lastName",
        "employeeId",
        department,
        "jobTitle",
        role,
        "managerId",
        "isActive",
        "createdAt",
        "updatedAt"
    ) VALUES (
        v_user_id,
        v_email,
        v_first_name,
        v_last_name,
        v_employee_id,
        v_department,
        v_job_title,
        v_role,
        v_manager_id,
        true,
        NOW(),
        NOW()
    );
    
    RAISE NOTICE '============================================';
    RAISE NOTICE '✅ SUCCESS: Employee profile created!';
    RAISE NOTICE '============================================';
    RAISE NOTICE 'User ID: %', v_user_id;
    RAISE NOTICE 'Email: %', v_email;
    RAISE NOTICE 'Name: % %', v_first_name, v_last_name;
    RAISE NOTICE 'Employee ID: %', v_employee_id;
    RAISE NOTICE 'Department: %', v_department;
    RAISE NOTICE 'Job Title: %', v_job_title;
    RAISE NOTICE 'Role: %', v_role;
    RAISE NOTICE '============================================';
    RAISE NOTICE 'Employee can now:';
    RAISE NOTICE '  1. Login with email/password';
    RAISE NOTICE '  4. Login with Google/GitHub afterwards';
    RAISE NOTICE '============================================';
    
EXCEPTION
    WHEN OTHERS THEN
        RAISE EXCEPTION '❌ Failed to create employee profile: %', SQLERRM;
END $$;

-- Verify the profile was created
SELECT 
    '✅ PROFILE CREATED' as status,
    id,
    email,
    "firstName" || ' ' || "lastName" as full_name,
    "employeeId",
    department,
    "jobTitle",
    role,
    "isActive",
    "createdAt"
FROM public.users
WHERE email = 'EMPLOYEE_EMAIL@company.com';  -- ← CHANGE THIS (same as above)
