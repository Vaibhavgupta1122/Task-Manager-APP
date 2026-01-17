-- Migration: Ensure CEO users always have EMP-CEO001 format
-- This creates a database trigger that automatically sets employee ID to EMP-CEO001
-- when a user's role is changed to CEO, ensuring it's always enforced at the database level

-- Create function to automatically set CEO employee ID
CREATE OR REPLACE FUNCTION public.ensure_ceo_employee_id()
RETURNS TRIGGER 
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
DECLARE
    ceo_role_id TEXT;
    user_role_name TEXT;
    current_emp_id TEXT;
    existing_ceo_user_id TEXT;
BEGIN
    -- Get CEO role ID
    SELECT id INTO ceo_role_id
    FROM "roles"
    WHERE UPPER("name") = 'CEO'
    LIMIT 1;
    
    -- Only proceed if CEO role exists and user's role_id is being set to CEO
    IF ceo_role_id IS NOT NULL AND NEW."role_id" = ceo_role_id THEN
        -- For UPDATE: Check if user already has CEO role with correct ID (to avoid unnecessary updates)
        IF TG_OP = 'UPDATE' THEN
            IF OLD."role_id" = ceo_role_id AND OLD."employeeId" = 'EMP-CEO001' THEN
                -- Already has correct ID, no change needed
                RETURN NEW;
            END IF;
        END IF;
        
        current_emp_id := NEW."employeeId";
        
        -- If employee ID is not EMP-CEO001 or doesn't start with EMP-CEO, update it
        IF current_emp_id IS NULL OR current_emp_id != 'EMP-CEO001' OR NOT current_emp_id LIKE 'EMP-CEO%' THEN
            -- Check if EMP-CEO001 is already taken by another user
            SELECT id INTO existing_ceo_user_id
            FROM "users"
            WHERE "employeeId" = 'EMP-CEO001' AND id != NEW.id
            LIMIT 1;
            
            IF existing_ceo_user_id IS NULL THEN
                -- EMP-CEO001 is available, set it
                NEW."employeeId" := 'EMP-CEO001';
                RAISE NOTICE 'Auto-updated CEO employee ID to EMP-CEO001 for user %', NEW.id;
            ELSE
                -- EMP-CEO001 is taken, find next available CEO ID
                DECLARE
                    next_ceo_number INTEGER := 2;
                    next_ceo_id TEXT;
                    id_exists BOOLEAN;
                BEGIN
                    LOOP
                        next_ceo_id := 'EMP-CEO' || LPAD(next_ceo_number::text, 3, '0');
                        SELECT EXISTS(
                            SELECT 1 FROM "users" 
                            WHERE "employeeId" = next_ceo_id AND id != NEW.id
                        ) INTO id_exists;
                        
                        IF NOT id_exists THEN
                            NEW."employeeId" := next_ceo_id;
                            RAISE NOTICE 'Auto-updated CEO employee ID to % for user % (EMP-CEO001 taken)', next_ceo_id, NEW.id;
                            EXIT;
                        END IF;
                        
                        next_ceo_number := next_ceo_number + 1;
                        
                        -- Safety check to prevent infinite loop
                        IF next_ceo_number > 999 THEN
                            RAISE WARNING 'Could not find available CEO employee ID for user %', NEW.id;
                            EXIT;
                        END IF;
                    END LOOP;
                END;
            END IF;
        END IF;
    END IF;
    
    RETURN NEW;
END;
$$;

-- Create trigger that fires BEFORE UPDATE on users table
-- This ensures the employee ID is set correctly when role_id changes to CEO
DROP TRIGGER IF EXISTS ensure_ceo_employee_id_trigger ON "users";
CREATE TRIGGER ensure_ceo_employee_id_trigger
    BEFORE UPDATE ON "users"
    FOR EACH ROW
    WHEN (NEW."role_id" IS DISTINCT FROM OLD."role_id" OR NEW."employeeId" IS DISTINCT FROM OLD."employeeId")
    EXECUTE FUNCTION public.ensure_ceo_employee_id();

-- Also create trigger for INSERT to handle new CEO users
DROP TRIGGER IF EXISTS ensure_ceo_employee_id_insert_trigger ON "users";
CREATE TRIGGER ensure_ceo_employee_id_insert_trigger
    BEFORE INSERT ON "users"
    FOR EACH ROW
    EXECUTE FUNCTION public.ensure_ceo_employee_id();

-- Grant execute permission on the function
GRANT EXECUTE ON FUNCTION public.ensure_ceo_employee_id() TO postgres, authenticated, anon;

-- Add comments for documentation
COMMENT ON FUNCTION public.ensure_ceo_employee_id() IS 'Automatically ensures CEO users have EMP-CEO001 format employee ID';
COMMENT ON TRIGGER ensure_ceo_employee_id_trigger ON "users" IS 'Ensures CEO users always have correct employee ID format when role is updated';
COMMENT ON TRIGGER ensure_ceo_employee_id_insert_trigger ON "users" IS 'Ensures new CEO users get correct employee ID format on creation';

-- Fix any existing CEO users that don't have the correct format
-- This is safe to run multiple times - it only updates users that need fixing
DO $$
DECLARE
    ceo_role_id TEXT;
    user_record RECORD;
    existing_ceo_user_id TEXT;
    next_ceo_number INTEGER;
    next_ceo_id TEXT;
    id_exists BOOLEAN;
    update_count INTEGER := 0;
BEGIN
    -- Get CEO role ID
    SELECT id INTO ceo_role_id
    FROM "roles"
    WHERE UPPER("name") = 'CEO'
    LIMIT 1;
    
    IF ceo_role_id IS NOT NULL THEN
        -- Find all CEO users with incorrect employee ID format
        -- This includes EMP-GEN format and any other non-CEO format
        -- Only update if employee ID doesn't start with EMP-CEO or is NULL
        FOR user_record IN
            SELECT 
                u.id,
                u."employeeId",
                u."createdAt"
            FROM "users" u
            WHERE u."role_id" = ceo_role_id
                AND (u."employeeId" IS NULL 
                     OR u."employeeId" LIKE 'EMP-GEN%'
                     OR NOT u."employeeId" LIKE 'EMP-CEO%')
            ORDER BY u."createdAt" ASC
        LOOP
            -- Check if EMP-CEO001 is available
            SELECT id INTO existing_ceo_user_id
            FROM "users"
            WHERE "employeeId" = 'EMP-CEO001' AND id != user_record.id
            LIMIT 1;
            
            IF existing_ceo_user_id IS NULL THEN
                -- EMP-CEO001 is available, set it
                BEGIN
                    UPDATE "users"
                    SET "employeeId" = 'EMP-CEO001', "updatedAt" = NOW()
                    WHERE id = user_record.id;
                    update_count := update_count + 1;
                    RAISE NOTICE 'Fixed CEO user %: set employee ID to EMP-CEO001', user_record.id;
                EXCEPTION WHEN unique_violation THEN
                    -- If unique constraint violation, EMP-CEO001 was taken between check and update
                    -- Find next available ID
                    RAISE NOTICE 'EMP-CEO001 became unavailable, finding next available for user %', user_record.id;
                    next_ceo_number := 2;
                    LOOP
                        next_ceo_id := 'EMP-CEO' || LPAD(next_ceo_number::text, 3, '0');
                        SELECT EXISTS(
                            SELECT 1 FROM "users" 
                            WHERE "employeeId" = next_ceo_id AND id != user_record.id
                        ) INTO id_exists;
                        
                        IF NOT id_exists THEN
                            UPDATE "users"
                            SET "employeeId" = next_ceo_id, "updatedAt" = NOW()
                            WHERE id = user_record.id;
                            update_count := update_count + 1;
                            RAISE NOTICE 'Fixed CEO user %: set employee ID to % (EMP-CEO001 taken)', user_record.id, next_ceo_id;
                            EXIT;
                        END IF;
                        
                        next_ceo_number := next_ceo_number + 1;
                        
                        -- Safety check
                        IF next_ceo_number > 999 THEN
                            RAISE WARNING 'Could not find available CEO employee ID for user %', user_record.id;
                            EXIT;
                        END IF;
                    END LOOP;
                END;
            ELSE
                -- EMP-CEO001 is taken, find next available
                next_ceo_number := 2;
                LOOP
                    next_ceo_id := 'EMP-CEO' || LPAD(next_ceo_number::text, 3, '0');
                    SELECT EXISTS(
                        SELECT 1 FROM "users" 
                        WHERE "employeeId" = next_ceo_id AND id != user_record.id
                    ) INTO id_exists;
                    
                    IF NOT id_exists THEN
                        BEGIN
                            UPDATE "users"
                            SET "employeeId" = next_ceo_id, "updatedAt" = NOW()
                            WHERE id = user_record.id;
                            update_count := update_count + 1;
                            RAISE NOTICE 'Fixed CEO user %: set employee ID to % (EMP-CEO001 taken)', user_record.id, next_ceo_id;
                            EXIT;
                        EXCEPTION WHEN unique_violation THEN
                            -- Continue to next number if this one was taken
                            next_ceo_number := next_ceo_number + 1;
                            IF next_ceo_number > 999 THEN
                                RAISE WARNING 'Could not find available CEO employee ID for user %', user_record.id;
                                EXIT;
                            END IF;
                        END;
                    ELSE
                        next_ceo_number := next_ceo_number + 1;
                    END IF;
                    
                    -- Safety check
                    IF next_ceo_number > 999 THEN
                        RAISE WARNING 'Could not find available CEO employee ID for user %', user_record.id;
                        EXIT;
                    END IF;
                END LOOP;
            END IF;
        END LOOP;
        
        RAISE NOTICE 'CEO employee ID fix completed: Updated % CEO user(s)', update_count;
    ELSE
        RAISE NOTICE 'CEO role not found, skipping employee ID fix';
    END IF;
END $$;

