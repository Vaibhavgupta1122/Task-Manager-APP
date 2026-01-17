-- Migration to update existing employee IDs to new format: EMP-{DEPT_CODE}{NUMBER}
-- This migration updates all existing users to have department-based sequential employee IDs
-- IMPORTANT: CEO users are protected and will use EMP-CEO001 format, not GEN

DO $$
DECLARE
    user_record RECORD;
    dept_code TEXT;
    new_emp_id TEXT;
    counter INTEGER;
    dept_counters JSONB := '{}'::JSONB;
    user_role_name TEXT;
    ceo_role_id TEXT;
BEGIN
    -- Get CEO role ID for protection
    SELECT id INTO ceo_role_id
    FROM "roles"
    WHERE UPPER("name") = 'CEO'
    LIMIT 1;
    
    -- Loop through all users ordered by creation date to maintain some consistency
    FOR user_record IN 
        SELECT 
            u.id,
            u."employeeId",
            u."department_id",
            u."role_id",
            d.code as department_code,
            u."createdAt"
        FROM "users" u
        LEFT JOIN "departments" d ON u."department_id" = d.id
        ORDER BY u."createdAt" ASC
    LOOP
        -- Check if user has CEO role - if so, use "CEO" instead of department code or "GEN"
        IF ceo_role_id IS NOT NULL AND user_record."role_id" = ceo_role_id THEN
            dept_code := 'CEO';
        ELSE
            -- Get department code, default to 'GEN' if no department (but NOT for CEO)
            dept_code := COALESCE(user_record.department_code, 'GEN');
        END IF;
        dept_code := UPPER(dept_code);
        
        -- Skip if user already has EMP-CEO001 (CEO protection)
        IF dept_code = 'CEO' AND user_record."employeeId" = 'EMP-CEO001' THEN
            RAISE NOTICE 'Skipping CEO user % - already has EMP-CEO001', user_record.id;
            CONTINUE;
        END IF;
        
        -- Initialize counter for this department if not exists
        IF dept_counters->dept_code IS NULL THEN
            dept_counters := jsonb_set(dept_counters, ARRAY[dept_code], '0'::jsonb);
        END IF;
        
        -- Get current counter and increment
        counter := (dept_counters->dept_code)::text::integer + 1;
        dept_counters := jsonb_set(dept_counters, ARRAY[dept_code], to_jsonb(counter));
        
        -- Generate new employee ID: EMP-CEO001 for first CEO, EMP-CEO{NUMBER} for others, EMP-{DEPT_CODE}{NUMBER} for rest
        IF dept_code = 'CEO' THEN
            IF counter = 1 THEN
                new_emp_id := 'EMP-CEO001';
            ELSE
                new_emp_id := 'EMP-CEO' || LPAD(counter::text, 3, '0');
            END IF;
        ELSE
            new_emp_id := 'EMP-' || dept_code || LPAD(counter::text, 3, '0');
        END IF;
        
        -- Update the user's employee ID
        UPDATE "users"
        SET "employeeId" = new_emp_id
        WHERE id = user_record.id;
        
        RAISE NOTICE 'Updated user % from % to %', user_record.id, user_record."employeeId", new_emp_id;
    END LOOP;
END $$;

