-- Migration to fix CEO employee ID to EMP-CEO001
-- This migration ensures all CEO users have the correct employee ID format
-- First CEO (by creation date) gets EMP-CEO001, others get sequential IDs

DO $$
DECLARE
    ceo_role_id TEXT;
    ceo_user_record RECORD;
    user_counter INTEGER := 0;
    new_emp_id TEXT;
    existing_check INTEGER;
BEGIN
    -- Get CEO role ID
    SELECT id INTO ceo_role_id
    FROM "roles"
    WHERE UPPER("name") = 'CEO'
    LIMIT 1;
    
    -- If CEO role doesn't exist, exit
    IF ceo_role_id IS NULL THEN
        RAISE NOTICE 'CEO role not found, skipping migration';
        RETURN;
    END IF;
    
    -- Loop through all CEO users ordered by creation date
    FOR ceo_user_record IN 
        SELECT 
            u.id,
            u."employeeId" as current_employee_id,
            u."firstName",
            u."lastName",
            u."createdAt"
        FROM "users" u
        WHERE u."role_id" = ceo_role_id
        ORDER BY u."createdAt" ASC
    LOOP
        user_counter := user_counter + 1;
        
        -- First CEO gets EMP-CEO001
        IF user_counter = 1 THEN
            new_emp_id := 'EMP-CEO001';
        ELSE
            -- Others get sequential IDs: EMP-CEO002, EMP-CEO003, etc.
            new_emp_id := 'EMP-CEO' || LPAD(user_counter::text, 3, '0');
        END IF;
        
        -- Skip if already has the correct ID
        IF ceo_user_record.current_employee_id = new_emp_id THEN
            RAISE NOTICE 'CEO user % already has correct ID: %', ceo_user_record.id, new_emp_id;
            CONTINUE;
        END IF;
        
        -- Check if the new employee ID is already taken by another user
        SELECT COUNT(*) INTO existing_check
        FROM "users"
        WHERE "employeeId" = new_emp_id
        AND id != ceo_user_record.id;
        
        -- If ID is taken, find next available
        IF existing_check > 0 THEN
            RAISE NOTICE 'Employee ID % is already taken, finding next available...', new_emp_id;
            
            -- Find next available CEO ID
            DECLARE
                counter INTEGER := user_counter;
                found_id TEXT;
            BEGIN
                LOOP
                    found_id := 'EMP-CEO' || LPAD(counter::text, 3, '0');
                    
                    SELECT COUNT(*) INTO existing_check
                    FROM "users"
                    WHERE "employeeId" = found_id
                    AND id != ceo_user_record.id;
                    
                    EXIT WHEN existing_check = 0;
                    counter := counter + 1;
                END LOOP;
                
                new_emp_id := found_id;
                RAISE NOTICE 'Using alternative ID: %', new_emp_id;
            END;
        END IF;
        
        -- Update the CEO user's employee ID
        UPDATE "users"
        SET "employeeId" = new_emp_id,
            "updatedAt" = NOW()
        WHERE id = ceo_user_record.id;
        
        RAISE NOTICE 'Updated CEO user % (% %): % -> %', 
            ceo_user_record.id, 
            ceo_user_record."firstName", 
            ceo_user_record."lastName",
            ceo_user_record.current_employee_id, 
            new_emp_id;
    END LOOP;
    
    RAISE NOTICE 'CEO employee ID migration completed. Processed % CEO user(s)', user_counter;
END $$;

