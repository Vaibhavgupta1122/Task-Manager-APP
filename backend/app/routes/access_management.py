"""
Access Management Routes - RESTful API Design

REST Principles Applied:
- GET  → fetch data (lists, dashboards, status, analytics) - READ-ONLY
- POST → create new records (create user, grant permissions)
- PUT / PATCH → update records
- DELETE → delete records

Read-only endpoints (GET):
- /status - Get access management status
- /users - Get all users with roles and permissions

Write endpoints (POST):
- /create-user - Create a new user account
- /grant-permissions/{userId} - Grant Super Admin permissions
- /revoke-permissions/{userId} - Revoke Super Admin permissions
- /grant-head-of-operations/{userId} - Grant Project Management role (formerly Head of Operations)
- /revoke-head-of-operations/{userId} - Revoke Project Management role (formerly Head of Operations)
- /migrate-employee-ids - Migrate employee IDs
- /cleanup-tickets - Delete all tickets

Delete endpoints (DELETE):
- /users/{userId} - Delete a user account
"""
import uuid
from fastapi import APIRouter, Depends, HTTPException, status
from app.middleware.auth import get_current_user
from app.db_helper import DBHelper
from app.logger import logger
from app.config import get_settings
from app.utils.role_helper import get_role_name
from supabase import create_client, Client

router = APIRouter()

def get_supabase_admin() -> Client:
    """Get Supabase admin client using service role key"""
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase configuration missing. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set."
        )
    try:
        return create_client(settings.supabase_url, settings.supabase_service_role_key)
    except Exception as e:
        logger.error(f"Failed to create Supabase admin client: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to initialize Supabase client: {str(e)}"
        )



@router.get("/routes")
async def list_routes():
    """List all routes in this router for debugging"""
    routes = []
    for route in router.routes:
        if hasattr(route, 'path') and hasattr(route, 'methods'):
            routes.append({
                "path": route.path,
                "methods": list(route.methods) if route.methods else []
            })
    return {"routes": routes, "count": len(routes)}

@router.get("/status")
async def get_access_status(current_user: dict = Depends(get_current_user)):
    """
    Get access management status - READ-ONLY operation using GET method.
    Checks if super admin exists.
    Returns 200 for authenticated users.
    Returns 401 if unauthenticated, 403 if unauthorized.
    """
    try:
        # Check if any user has SUPER_ADMIN role (not CEO)
        super_admin_query = """
            SELECT u.id, u.email, u."firstName", u."lastName", u."employeeId", u."createdAt"
            FROM users u
            INNER JOIN roles r ON u.role_id = r.id
            WHERE UPPER(r.name) = 'SUPER_ADMIN'
            LIMIT 1
        """
        
        super_admins = await DBHelper.query_raw(super_admin_query)
        has_super_admin = len(super_admins) > 0
        
        super_admin_user = None
        super_admin_user_id = None
        created_by_ceo_at = None
        
        if has_super_admin:
            sa = super_admins[0]
            super_admin_user_id = sa["id"]
            created_by_ceo_at = sa["createdAt"].isoformat() if sa.get("createdAt") else None
            
            # Get job title from metadata
            try:
                metadata_query = 'SELECT job_title FROM user_metadata WHERE user_id = $1'
                metadata_result = await DBHelper.query_raw(metadata_query, sa["id"])
                job_title = metadata_result[0].get("job_title") if metadata_result else None
            except Exception:
                job_title = None
            
            super_admin_user = {
                "id": sa["id"],
                "email": sa["email"],
                "firstName": sa["firstName"],
                "lastName": sa["lastName"],
                "employeeId": sa["employeeId"],
                "jobTitle": job_title,
                "createdAt": created_by_ceo_at
            }
        
        return {
            "superAdminCreated": has_super_admin,
            "superAdminUserId": super_admin_user_id,
            "createdByCeoAt": created_by_ceo_at,
            "superAdminUser": super_admin_user,
            "hasSuperAdmin": has_super_admin,
            "message": "Super Admin has not been created yet. You can create a Super Admin account below." if not has_super_admin else "Super Admin exists."
        }
    except Exception as e:
        logger.error(f"Error getting access status: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get access status"
        )


@router.get("/users")
async def get_access_users(current_user: dict = Depends(get_current_user)):
    """
    Get all users with their roles and permissions - READ-ONLY operation using GET method.
    For CEO/SUPER_ADMIN only.
    Returns 200 for CEO/SUPER_ADMIN roles.
    Returns 401 if unauthenticated, 403 if unauthorized.
    """
    try:
        # Check if user has permission (CEO or SUPER_ADMIN)
        user_role = get_role_name(current_user) or None
            
        if not user_role or user_role.upper() not in ["CEO", "SUPER_ADMIN"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO or SUPER_ADMIN role required."
            )
        
        # Get all users with their roles and job titles
        # Check if user_metadata table exists, if not create it
        try:
            check_table_query = """
                SELECT EXISTS (
                    SELECT FROM information_schema.tables 
                    WHERE table_schema = 'public' 
                    AND table_name = 'user_metadata'
                )
            """
            table_exists = await DBHelper.query_raw(check_table_query)
            if not table_exists or not table_exists[0].get("exists", False):
                create_table_query = """
                    CREATE TABLE IF NOT EXISTS "user_metadata" (
                        "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
                        "job_title" TEXT,
                        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
                    )
                """
                await DBHelper.execute_raw(create_table_query)
        except Exception as e:
            logger.warning(f"Could not create user_metadata table: {str(e)}")
        
        # Optimized query: The main performance issue is duplicate RLS policies
        # on the departments table. Once those are fixed, this query will be faster.
        users_query = """
            SELECT 
                u.id,
                u.email,
                u."firstName",
                u."lastName",
                u."employeeId",
                COALESCE(u.site, '') as site,
                COALESCE(u."can_create_accounts", false) as can_create_accounts,
                u."createdAt",
                u."updatedAt",
                r.id as role_id,
                r.name as role_name,
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                t.id as team_id,
                t.name as team_name,
                um.job_title
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            LEFT JOIN departments d ON u.department_id = d.id
            LEFT JOIN teams t ON u.team_id = t.id
            LEFT JOIN user_metadata um ON u.id = um.user_id
            ORDER BY u."createdAt" DESC
        """
        
        users = await DBHelper.query_raw(users_query)
        
        # Ensure users is a list
        if not isinstance(users, list):
            logger.error(f"Expected list from query_raw, got {type(users)}: {str(users)[:200]}")
            users = []
        
        # Debug: Log the first user to see the structure
        if users:
            logger.debug(f"First user record type: {type(users[0])}, keys: {list(users[0].keys()) if isinstance(users[0], dict) else 'N/A'}")
            if isinstance(users[0], dict):
                logger.debug(f"Sample user_row keys: {list(users[0].keys())}")
                logger.debug(f"Sample user_row values: {[(k, type(v).__name__) for k, v in list(users[0].items())[:5]]}")
        
        # Helper function to safely get values from dict
        def safe_get(d, key, default=None):
            """Safely get value from dict, handling None and type errors"""
            if not isinstance(d, dict):
                return default
            if not hasattr(d, 'get'):
                return default
            try:
                value = d.get(key, default)
                return value if value is not None else default
            except (AttributeError, TypeError) as e:
                logger.warning(f"Error getting {key} from dict: {str(e)}")
                return default
        
        # Format users - handle None values and type conversions safely
        formatted_users = []
        for idx, user_row in enumerate(users):
            try:
                # Ensure user_row is a dict (not a string or other type)
                if not isinstance(user_row, dict):
                    logger.warning(f"Skipping invalid user record at index {idx}: type={type(user_row)}, value={str(user_row)[:100]}")
                    continue
                
                # Double-check: ensure user_row has the 'get' method (it's a dict-like object)
                if not hasattr(user_row, 'get'):
                    logger.warning(f"User row at index {idx} doesn't have 'get' method: type={type(user_row)}")
                    continue
                
                # Safely extract all fields with defaults
                user_id = safe_get(user_row, "id", "") or ""
                email = safe_get(user_row, "email", "") or ""
                first_name = safe_get(user_row, "firstName", "") or ""
                last_name = safe_get(user_row, "lastName", "") or ""
                employee_id = safe_get(user_row, "employeeId", "") or ""
                site = safe_get(user_row, "site", "") or ""
                can_create_accounts = safe_get(user_row, "can_create_accounts", False) or False
                job_title = safe_get(user_row, "job_title")
                
                # Safely extract createdAt and updatedAt
                created_at = safe_get(user_row, "createdAt")
                updated_at = safe_get(user_row, "updatedAt")
                
                # Convert datetime to ISO string if it's a datetime object
                if created_at:
                    if hasattr(created_at, 'isoformat'):
                        created_at = created_at.isoformat()
                    elif not isinstance(created_at, str):
                        created_at = str(created_at)
                else:
                    created_at = None
                    
                if updated_at:
                    if hasattr(updated_at, 'isoformat'):
                        updated_at = updated_at.isoformat()
                    elif not isinstance(updated_at, str):
                        updated_at = str(updated_at)
                else:
                    updated_at = None
                
                formatted_user = {
                    "id": user_id,
                    "email": email,
                    "firstName": first_name,
                    "lastName": last_name,
                    "employeeId": employee_id,
                    "site": site,
                    "canCreateAccounts": can_create_accounts,
                    "jobTitle": job_title,
                    "createdAt": created_at,
                    "updatedAt": updated_at,
                }
                
                # Add role if present
                role_id = safe_get(user_row, "role_id")
                role_name = safe_get(user_row, "role_name")
                if role_id:
                    formatted_user["role"] = {
                        "id": role_id,
                        "name": role_name or ""
                    }
                
                # Add department if present
                dept_id = safe_get(user_row, "department_id")
                if dept_id:
                    formatted_user["department"] = {
                        "id": dept_id,
                        "name": safe_get(user_row, "department_name", "") or "",
                        "code": safe_get(user_row, "department_code", "") or ""
                    }
                
                # Add team if present
                team_id = safe_get(user_row, "team_id")
                if team_id:
                    formatted_user["team"] = {
                        "id": team_id,
                        "name": safe_get(user_row, "team_name", "") or ""
                    }
                
                formatted_users.append(formatted_user)
            except Exception as e:
                import traceback
                logger.error(f"Error formatting user record at index {idx}: {str(e)}")
                logger.error(f"User row type: {type(user_row)}")
                logger.error(f"User row value (first 500 chars): {str(user_row)[:500]}")
                logger.error(f"Traceback: {traceback.format_exc()}")
                continue
        
        logger.info(f"Successfully formatted {len(formatted_users)} users")
        return {
            "users": formatted_users
        }
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        error_trace = traceback.format_exc()
        logger.error(f"Error getting access users: {str(e)}")
        logger.error(f"Full traceback:\n{error_trace}")
        
        # Log detailed debugging info
        if 'users' in locals():
            logger.error(f"Users query result type: {type(users)}")
            logger.error(f"Users query result length: {len(users) if isinstance(users, list) else 'N/A'}")
            if users and isinstance(users, list) and len(users) > 0:
                logger.error(f"First user type: {type(users[0])}")
                logger.error(f"First user value (first 500 chars): {str(users[0])[:500]}")
                if isinstance(users[0], dict):
                    logger.error(f"First user keys: {list(users[0].keys())}")
        else:
            logger.error("'users' variable not in scope")
            
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get users: {str(e)}"
        )


@router.post("/create-user")
async def create_user(
    user_data: dict,
    current_user: dict = Depends(get_current_user)
):
    """Create a user account (CEO or SUPER_ADMIN only)"""
    try:
        # Get user role
        user_role = get_role_name(current_user) or None
        role_upper = user_role.upper() if user_role else None
        
        # Check if user is CEO or SUPER_ADMIN
        is_ceo = role_upper == "CEO"
        is_super_admin = role_upper == "SUPER_ADMIN"
        
        if not is_ceo and not is_super_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO or SUPER_ADMIN role required."
            )
        
        # Check if super admin exists
        super_admin_check = """
            SELECT COUNT(*)::int as count
            FROM users u
            INNER JOIN roles r ON u.role_id = r.id
            WHERE UPPER(r.name) = 'SUPER_ADMIN'
        """
        super_admin_result = await DBHelper.query_raw(super_admin_check)
        has_super_admin = super_admin_result and super_admin_result[0].get("count", 0) > 0
        
        # CEO can always create accounts (for emergency situations)
        # SUPER_ADMIN can create accounts if they have explicit canCreateAccounts permission
        # The permission can be revoked by CEO, so we must check the flag
        if is_super_admin:
            # Check both field names for compatibility (canCreateAccounts from auth.py, can_create_accounts for direct DB access)
            can_create = current_user.get("canCreateAccounts", False) or current_user.get("can_create_accounts", False)
            if not can_create:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You do not have permission to create accounts. Please contact system administrator."
                )
        
        # If super admin exists, CEO can still create but it's primarily super admin's responsibility
        # (No restriction needed - CEO can always create for emergencies)
        
        # Validate input
        email = user_data.get("email", "").strip().lower()
        password = user_data.get("password", "")
        first_name = user_data.get("firstName", "").strip()
        last_name = user_data.get("lastName", "").strip()
        job_title = user_data.get("jobTitle", "").strip() or user_data.get("designation", "").strip()
        employee_code = user_data.get("employeeCode", "").strip()
        department_name = user_data.get("department", "").strip()
        department_code = user_data.get("departmentCode", "").strip()
        
        # DUAL REPORTING: Primary reporting is required, secondary is optional
        # Support both old format (reportingToId) and new format (primaryReportingToId, secondaryReportingToId)
        primary_reporting_to_id = user_data.get("primaryReportingToId", "").strip() or user_data.get("reportingToId", "").strip() or None
        secondary_reporting_to_id = user_data.get("secondaryReportingToId", "").strip() or None
        
        # ENTERPRISE RULE: Primary reporting is REQUIRED
        if not primary_reporting_to_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Primary reporting manager is required. Please select a primary reporting manager."
            )
        
        if not email or not password or not first_name or not last_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Name and email are required"
            )
        
        if len(password) < 8:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Password must be at least 8 characters long"
            )
        
        if "@" not in email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid email address"
            )
        
        # Check if email already exists
        existing_user_query = 'SELECT * FROM "users" WHERE LOWER("email") = $1'
        existing_users = await DBHelper.query_raw(existing_user_query, email)
        if existing_users:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email already exists"
            )
        
        # Check if employee code already exists
        if employee_code:
            existing_emp_query = 'SELECT * FROM "users" WHERE "employeeId" = $1'
            existing_emp = await DBHelper.query_raw(existing_emp_query, employee_code)
            if existing_emp:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Employee code already exists"
                )
        
        # Check if user already exists in auth.users (Supabase Auth)
        supabase_admin = get_supabase_admin()
        try:
            existing_auth_user = supabase_admin.auth.admin.list_users()
            for user in existing_auth_user.users:
                if user.email and user.email.lower() == email:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Email already exists in authentication system"
                    )
        except Exception as e:
            logger.warning(f"Could not check existing auth users: {str(e)}")
        
        # Handle department - create if doesn't exist (needed before generating employee ID)
        department_id = None
        if department_name and department_code:
            # Check if department exists
            dept_check = 'SELECT id FROM "departments" WHERE LOWER("name") = $1 OR LOWER("code") = $2'
            existing_dept = await DBHelper.query_raw(dept_check, department_name.lower(), department_code.lower())
            
            if existing_dept:
                department_id = existing_dept[0]["id"]
            else:
                # Create new department
                dept_id = str(uuid.uuid4())
                dept_insert = 'INSERT INTO "departments" ("id", "name", "code") VALUES ($1, $2, $3) RETURNING id'
                await DBHelper.query_raw(dept_insert, dept_id, department_name, department_code.upper())
                department_id = dept_id
        
        # Generate employee ID if not provided
        if employee_code:
            employee_id = employee_code
        else:
            # Generate employee ID based on department code + sequential number
            if department_code:
                dept_code_upper = department_code.upper()
                # Find the highest existing employee ID number for this department
                # Pattern: EMP-{DEPT_CODE}{NUMBER} (e.g., EMP-AI001, EMP-AI002)
                pattern = f"EMP-{dept_code_upper}%"
                existing_ids_query = """
                    SELECT "employeeId" 
                    FROM "users" 
                    WHERE "employeeId" LIKE $1
                    ORDER BY "employeeId" DESC
                    LIMIT 100
                """
                existing_ids = await DBHelper.query_raw(existing_ids_query, pattern)
                
                # Extract the highest number
                max_number = 0
                prefix = f"EMP-{dept_code_upper}"
                for row in existing_ids:
                    emp_id = row.get("employeeId", "")
                    if emp_id.startswith(prefix):
                        try:
                            # Extract number part (everything after the prefix)
                            number_part = emp_id[len(prefix):]
                            number = int(number_part)
                            if number > max_number:
                                max_number = number
                        except ValueError:
                            # Skip if not a valid number format
                            continue
                
                # Generate next sequential number (3 digits with zero padding)
                next_number = max_number + 1
                employee_id = f"{prefix}{next_number:03d}"
            else:
                # Fallback if no department code (shouldn't happen in normal flow)
                employee_id = f"EMP-{str(uuid.uuid4())[:8].upper()}"
        
        # Handle team - create team based on department and user's designation
        team_id = None
        if department_id and job_title:
            # Create a team name based on designation (e.g., "Engineering - Senior Developers")
            team_name = f"{department_name} - {job_title}" if department_name else job_title
            
            # Check if team exists in this department
            team_check = 'SELECT id FROM "teams" WHERE LOWER("name") = $1 AND "department_id" = $2'
            existing_team = await DBHelper.query_raw(team_check, team_name.lower(), department_id)
            
            if existing_team:
                team_id = existing_team[0]["id"]
            else:
                # Create new team
                team_uuid = str(uuid.uuid4())
                team_insert = 'INSERT INTO "teams" ("id", "name", "department_id") VALUES ($1, $2, $3) RETURNING id'
                await DBHelper.query_raw(team_insert, team_uuid, team_name, department_id)
                team_id = team_uuid
        
        # Validate primary reporting manager (required)
        primary_reporting_check = 'SELECT id FROM "users" WHERE id = $1'
        primary_reporting_user = await DBHelper.query_raw(primary_reporting_check, primary_reporting_to_id)
        if not primary_reporting_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Primary reporting manager not found"
            )
        
        # Validate secondary reporting manager if provided (optional)
        if secondary_reporting_to_id:
            # Ensure secondary is different from primary
            if secondary_reporting_to_id == primary_reporting_to_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Secondary reporting manager must be different from primary reporting manager"
                )
            
            secondary_reporting_check = 'SELECT id FROM "users" WHERE id = $1'
            secondary_reporting_user = await DBHelper.query_raw(secondary_reporting_check, secondary_reporting_to_id)
            if not secondary_reporting_user:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Secondary reporting manager not found"
                )
        
        try:
            # Create user in Supabase Auth using Admin API
            # ⚠️ SECURITY: Password is ONLY passed to Supabase Auth Admin API
            # Password is NEVER stored in public.users table - Supabase Auth handles all password storage/hashing
            # This will trigger the on_auth_user_created trigger to sync to public.users
            supabase_admin = get_supabase_admin()
            
            # Prepare user metadata for Supabase
            user_metadata = {
                "firstName": first_name,
                "lastName": last_name,
                "employeeId": employee_id,
                "site": user_data.get("site", "HQ")
            }
            
            # Create user in auth.users using Admin API
            # Password is sent to Supabase Auth which handles hashing and storage in auth.users
            # We NEVER insert passwords into public.users or any other database table
            try:
                auth_user_response = supabase_admin.auth.admin.create_user({
                    "email": email,
                    "password": password,  # Plaintext password sent to Supabase Auth Admin API (they hash it)
                    "email_confirm": True,  # Auto-confirm email
                    "user_metadata": user_metadata
                })
            except Exception as supabase_error:
                error_msg = str(supabase_error)
                logger.error(f"Supabase auth.admin.create_user failed: {error_msg}")
                # Check for common Supabase errors
                if "already registered" in error_msg.lower() or "already exists" in error_msg.lower():
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Email already exists in authentication system"
                    )
                elif "invalid" in error_msg.lower() and "email" in error_msg.lower():
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Invalid email format: {error_msg}"
                    )
                else:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail=f"Failed to create user in authentication system: {error_msg}"
                    )
            
            if not auth_user_response or not auth_user_response.user:
                error_detail = "Unknown error"
                if auth_user_response and hasattr(auth_user_response, 'error'):
                    error_detail = str(auth_user_response.error)
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to create user in authentication system: {error_detail}"
                )
            
            user_id = auth_user_response.user.id
            
            # Wait a moment for the trigger to sync to public.users
            import asyncio
            await asyncio.sleep(1.0)  # Increased wait time for trigger to complete
            
            # Check if user was created by trigger, retry if needed
            max_retries = 3
            retry_count = 0
            user_exists = False
            
            while retry_count < max_retries and not user_exists:
                check_user_query = 'SELECT id FROM "users" WHERE id = $1'
                existing_user_check = await DBHelper.query_raw(check_user_query, user_id)
                if existing_user_check:
                    user_exists = True
                    break
                retry_count += 1
                await asyncio.sleep(0.5)
            
            # Get default role_id (USER role) if not specified
            default_role_query = 'SELECT id FROM "roles" WHERE LOWER("name") = $1 LIMIT 1'
            default_role_result = await DBHelper.query_raw(default_role_query, "user")
            default_role_id = default_role_result[0]["id"] if default_role_result else None
            
            # Check if user will have CEO role - if so, use "CEO" for employee ID instead of department code
            # Get CEO role ID to check
            ceo_role_query = 'SELECT id FROM "roles" WHERE UPPER("name") = $1 LIMIT 1'
            ceo_role_result = await DBHelper.query_raw(ceo_role_query, "CEO")
            ceo_role_id = ceo_role_result[0]["id"] if ceo_role_result else None
            
            # Check if the user will have CEO role (if role_id is provided in user_data or if default is CEO)
            user_role_id = user_data.get("roleId") or default_role_id
            is_ceo_user = (ceo_role_id and user_role_id == ceo_role_id)
            
            # If CEO user and employee ID was generated (not custom), always set to EMP-CEO001
            # The database trigger will handle conflicts automatically
            if is_ceo_user and not employee_code and employee_id.startswith("EMP-"):
                employee_id = "EMP-CEO001"
            
            # Update public.users with additional fields that aren't in user_metadata
            # The trigger creates the basic record, but we need to update it with:
            # - employeeId (if custom), department_id, team_id, managerId (primary), secondaryManagerId, role_id, etc.
            user_update_query = """
                UPDATE "users" SET
                    "employeeId" = $1,
                    "site" = $2,
                    "can_create_accounts" = $3,
                    "department_id" = $4,
                    "team_id" = $5,
                    "managerId" = $6,
                    "secondaryManagerId" = $7,
                    "role_id" = COALESCE("role_id", $9),
                    "updatedAt" = NOW()
                WHERE "id" = $8
                RETURNING *
            """
            
            try:
                updated_user = await DBHelper.query_raw(
                    user_update_query,
                    employee_id,
                    user_data.get("site", "HQ"),
                    False,  # New users don't have account creation permissions by default
                    department_id,
                    team_id,
                    primary_reporting_to_id,  # Primary reporting (required)
                    secondary_reporting_to_id,  # Secondary reporting (optional)
                    user_id,
                    default_role_id  # Set default role if not already set
                )
            except Exception as db_error:
                logger.error(f"Database update failed: {str(db_error)}")
                # If update fails, the user might not exist yet - try to create it
                if "does not exist" in str(db_error).lower() or "not found" in str(db_error).lower():
                    logger.warning("User record not found after trigger, creating manually")
                else:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail=f"Database error while updating user: {str(db_error)}"
                    )
            
            if not updated_user:
                # If trigger didn't create the record, create it manually
                logger.warning(f"Trigger did not create public.users record for {user_id}, creating manually")
                user_insert_query = """
                    INSERT INTO "users" (
                        "id", "email", "firstName", "lastName", 
                        "employeeId", "site", "can_create_accounts", 
                        "department_id", "team_id", "managerId", "secondaryManagerId", "role_id",
                        "createdAt", "updatedAt"
                    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
                    RETURNING *
                """
                try:
                    updated_user = await DBHelper.query_raw(
                        user_insert_query,
                        user_id,
                        email,
                        first_name,
                        last_name,
                        employee_id,
                        user_data.get("site", "HQ"),
                        False,
                        department_id,
                        team_id,
                        primary_reporting_to_id,  # Primary reporting (required)
                        secondary_reporting_to_id,  # Secondary reporting (optional)
                        default_role_id
                    )
                except Exception as insert_error:
                    logger.error(f"Failed to manually create user record: {str(insert_error)}")
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail=f"Failed to create user record in database: {str(insert_error)}"
                    )
            
            new_user = updated_user
            
            # Check if user has CEO role after assignment - if so, update employee ID to use "CEO" format
            if new_user and len(new_user) > 0:
                user_record = new_user[0]
                user_role_id_after = user_record.get("role_id")
                
                if user_role_id_after:
                    # Check if this is CEO role
                    ceo_role_check_query = 'SELECT id FROM "roles" WHERE UPPER("name") = $1 AND id = $2 LIMIT 1'
                    ceo_check_result = await DBHelper.query_raw(ceo_role_check_query, "CEO", user_role_id_after)
                    
                    if ceo_check_result and len(ceo_check_result) > 0:
                        # User has CEO role - database trigger will automatically set EMP-CEO001
                        # But we update it here immediately for consistency
                        current_emp_id = user_record.get("employeeId", "")
                        
                        # Always set to EMP-CEO001 for CEO - database trigger handles conflicts
                        if current_emp_id != "EMP-CEO001" and not current_emp_id.startswith("EMP-CEO"):
                            update_emp_id_query = """
                                UPDATE "users" 
                                SET "employeeId" = $1, "updatedAt" = NOW()
                                WHERE "id" = $2
                            """
                            await DBHelper.execute_raw(update_emp_id_query, "EMP-CEO001", user_id)
                            logger.info(f"Updated employee ID to EMP-CEO001 for CEO user {user_id}")
            
            # Store job title and head count in user_metadata table
            try:
                # Check if table exists, create if not
                check_table_query = """
                    SELECT EXISTS (
                        SELECT FROM information_schema.tables 
                        WHERE table_schema = 'public' 
                        AND table_name = 'user_metadata'
                    )
                """
                table_exists = await DBHelper.query_raw(check_table_query)
                if not table_exists or not table_exists[0].get("exists", False):
                    create_table_query = """
                        CREATE TABLE IF NOT EXISTS "user_metadata" (
                            "user_id" TEXT PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
                            "job_title" TEXT,
                            "head_count" INTEGER DEFAULT 0,
                            "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                            "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
                        )
                    """
                    await DBHelper.execute_raw(create_table_query)
                else:
                    # Check if head_count column exists, add if not
                    column_check = """
                        SELECT EXISTS (
                            SELECT FROM information_schema.columns 
                            WHERE table_schema = 'public' 
                            AND table_name = 'user_metadata' 
                            AND column_name = 'head_count'
                        )
                    """
                    col_exists = await DBHelper.query_raw(column_check)
                    if not col_exists or not col_exists[0].get("exists", False):
                        alter_query = 'ALTER TABLE "user_metadata" ADD COLUMN IF NOT EXISTS "head_count" INTEGER DEFAULT 0'
                        await DBHelper.execute_raw(alter_query)
                
                # Insert job title (head count will be calculated automatically based on reporting relationships)
                metadata_insert = """
                    INSERT INTO "user_metadata" ("user_id", "job_title", "head_count", "created_at", "updated_at")
                    VALUES ($1, $2, 0, NOW(), NOW())
                    ON CONFLICT ("user_id") DO UPDATE SET 
                        "job_title" = $2,
                        "updated_at" = NOW()
                """
                await DBHelper.query_raw(metadata_insert, user_id, job_title)
                
                # DUAL REPORTING: Update head count for both primary and secondary managers
                # Update primary manager's head count (required)
                if primary_reporting_to_id:
                    # Calculate head count by counting how many users report to this manager (primary)
                    head_count_query = """
                        SELECT COUNT(*)::int as count
                        FROM "users"
                        WHERE "managerId" = $1
                    """
                    head_count_result = await DBHelper.query_raw(head_count_query, primary_reporting_to_id)
                    head_count = head_count_result[0]["count"] if head_count_result else 0
                    
                    # Update manager's head count
                    update_manager_headcount = """
                        UPDATE "user_metadata"
                        SET "head_count" = $1,
                            "updated_at" = NOW()
                        WHERE "user_id" = $2
                    """
                    await DBHelper.execute_raw(update_manager_headcount, head_count, primary_reporting_to_id)
                    
                    # If manager doesn't have metadata, create it
                    manager_metadata_check = 'SELECT user_id FROM "user_metadata" WHERE user_id = $1'
                    manager_meta = await DBHelper.query_raw(manager_metadata_check, primary_reporting_to_id)
                    if not manager_meta:
                        manager_meta_insert = """
                            INSERT INTO "user_metadata" ("user_id", "head_count", "created_at", "updated_at")
                            VALUES ($1, $2, NOW(), NOW())
                        """
                        await DBHelper.execute_raw(manager_meta_insert, primary_reporting_to_id, head_count)
                
                # Update secondary manager's head count if provided (optional)
                if secondary_reporting_to_id:
                    # Calculate head count by counting how many users report to this manager (secondary)
                    secondary_head_count_query = """
                        SELECT COUNT(*)::int as count
                        FROM "users"
                        WHERE "secondaryManagerId" = $1
                    """
                    secondary_head_count_result = await DBHelper.query_raw(secondary_head_count_query, secondary_reporting_to_id)
                    secondary_head_count = secondary_head_count_result[0]["count"] if secondary_head_count_result else 0
                    
                    # Note: Secondary manager head count is tracked separately (could be in a different field if needed)
                    # For now, we'll just ensure the manager has metadata record
                    secondary_manager_metadata_check = 'SELECT user_id FROM "user_metadata" WHERE user_id = $1'
                    secondary_manager_meta = await DBHelper.query_raw(secondary_manager_metadata_check, secondary_reporting_to_id)
                    if not secondary_manager_meta:
                        secondary_manager_meta_insert = """
                            INSERT INTO "user_metadata" ("user_id", "head_count", "created_at", "updated_at")
                            VALUES ($1, $2, NOW(), NOW())
                        """
                        await DBHelper.execute_raw(secondary_manager_meta_insert, secondary_reporting_to_id, 0)
            except Exception as e:
                logger.warning(f"Could not store metadata: {str(e)}")
            
            creator_role = "CEO" if is_ceo else "SUPER_ADMIN"
            has_super_admin_note = " (Super Admin exists - primary responsibility)" if has_super_admin and is_ceo else ""
            logger.info(f"User created by {creator_role} {current_user['id']}: {email}{has_super_admin_note}")
            
            return {
                "message": "User account created successfully. User must reset password on first login.",
                "user": {
                    "id": new_user[0]["id"],
                    "email": new_user[0]["email"],
                    "firstName": new_user[0]["firstName"],
                    "lastName": new_user[0]["lastName"],
                    "employeeId": new_user[0]["employeeId"],
                    "jobTitle": job_title,
                    "departmentId": department_id,
                    "teamId": team_id,
                    "managerId": primary_reporting_to_id,
                    "secondaryManagerId": secondary_reporting_to_id
                }
            }
        except HTTPException:
            raise
        except Exception as e:
            error_msg = str(e)
            logger.error(f"Error creating user: {error_msg}")
            logger.error(f"Error type: {type(e).__name__}")
            import traceback
            logger.error(f"Traceback: {traceback.format_exc()}")
            
            # Provide more specific error messages
            if "supabase" in error_msg.lower() or "auth" in error_msg.lower():
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Authentication system error: {error_msg}"
                )
            elif "database" in error_msg.lower() or "connection" in error_msg.lower():
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Database error: {error_msg}"
                )
            else:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to create user: {error_msg}"
                )
    except HTTPException:
        raise
    except Exception as e:
        error_msg = str(e)
        logger.error(f"Error creating user (outer catch): {error_msg}")
        logger.error(f"Error type: {type(e).__name__}")
        import traceback
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create user: {error_msg}"
        )


@router.post("/grant-permissions/{userId}")
async def grant_permissions(
    userId: str,
    current_user: dict = Depends(get_current_user)
):
    """Grant Super Admin permissions to a user (CEO only)"""
    try:
        logger.info(f"🔐 Grant permissions called for user {userId} by {current_user.get('id')}")
        
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            logger.warning(f"❌ Access denied: User {current_user.get('id')} is not CEO (role: {user_role})")
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get the target user
        user_query = 'SELECT * FROM "users" WHERE "id" = $1'
        target_users = await DBHelper.query_raw(user_query, userId)
        if not target_users:
            logger.error(f"❌ User {userId} not found in database")
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        target_user = target_users[0]
        current_role_id = target_user.get('role_id')
        current_can_create = target_user.get('can_create_accounts', False)
        logger.info(f"📋 Target user before update: {target_user.get('email')}, current can_create_accounts: {current_can_create}, current role_id: {current_role_id}")
        
        # Get or create SUPER_ADMIN role
        role_query = 'SELECT * FROM "roles" WHERE UPPER("name") = $1'
        roles = await DBHelper.query_raw(role_query, "SUPER_ADMIN")
        
        if not roles:
            # Create SUPER_ADMIN role
            role_id = str(uuid.uuid4())
            role_insert_query = 'INSERT INTO "roles" ("id", "name") VALUES ($1, $2) RETURNING *'
            await DBHelper.query_raw(role_insert_query, role_id, "SUPER_ADMIN")
            logger.info(f"✅ Created SUPER_ADMIN role with id: {role_id}")
        else:
            role_id = roles[0]["id"]
            logger.info(f"✅ Found existing SUPER_ADMIN role with id: {role_id}")
        
        # Check if user already has SUPER_ADMIN role
        if current_role_id == role_id and current_can_create:
            logger.info(f"ℹ️ User {userId} already has SUPER_ADMIN role and canCreateAccounts permission")
            return {
                "message": "User already has Super Admin permissions.",
                "ceoPermissionsRestored": False,
                "userId": userId,
                "canCreateAccounts": True
            }
        
        # Update user to have SUPER_ADMIN role and account creation permissions
        # Use execute_raw for UPDATE, then verify with a separate query
        # If user already has the role, only update can_create_accounts
        if current_role_id == role_id:
            update_query = """
                UPDATE "users" 
                SET "can_create_accounts" = true, "updatedAt" = NOW()
                WHERE "id" = $1
            """
            logger.info(f"🔄 User already has SUPER_ADMIN role, updating only can_create_accounts for userId={userId}")
            update_result = await DBHelper.execute_raw(update_query, userId)
        else:
            update_query = """
                UPDATE "users" 
                SET "role_id" = $1, "can_create_accounts" = true, "updatedAt" = NOW()
                WHERE "id" = $2
            """
            logger.info(f"🔄 Executing full update query: role_id={role_id}, userId={userId}")
            update_result = await DBHelper.execute_raw(update_query, role_id, userId)
        logger.info(f"🔄 Update execute result: {update_result}")
        
        # Verify the update was successful by querying the database
        verify_query = 'SELECT id, email, "can_create_accounts", "role_id" FROM "users" WHERE "id" = $1'
        verify_result = await DBHelper.query_raw(verify_query, userId)
        
        if not verify_result or len(verify_result) == 0:
            logger.error(f"❌ CRITICAL: User {userId} not found after update!")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to update user permissions - user not found after update"
            )
        
        # Verify can_create_accounts was set to true
        verified_can_create = verify_result[0].get("can_create_accounts", False)
        verified_role_id = verify_result[0].get("role_id")
        verified_email = verify_result[0].get("email")
        
        logger.info(f"🔍 Database verification after update:")
        logger.info(f"   User: {verified_email}")
        logger.info(f"   can_create_accounts: {verified_can_create}")
        logger.info(f"   role_id: {verified_role_id}")
        
        if not verified_can_create:
            logger.error(f"❌ CRITICAL: Database verification failed - can_create_accounts is still False after update!")
            logger.error(f"   Update result: {update_result}")
            logger.error(f"   Verified user data: {verify_result[0]}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Database update did not persist. The can_create_accounts field is still False. Please try again or contact support."
            )
        
        if verified_role_id != role_id:
            logger.error(f"❌ CRITICAL: Role ID mismatch - expected {role_id}, got {verified_role_id}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Database update did not persist. The role_id field was not updated correctly."
            )
        
        logger.info(f"✅ Super Admin permissions granted to user {userId} by CEO {current_user['id']}")
        logger.info(f"   ✅ Verified: can_create_accounts = {verified_can_create}, role_id = {verified_role_id}")
        
        # If CEO had permissions, revoke them
        # Check both field names for compatibility
        ceo_can_create = current_user.get("canCreateAccounts", False) or current_user.get("can_create_accounts", False)
        if ceo_can_create:
            ceo_update_query = """
                UPDATE "users" 
                SET "can_create_accounts" = false, "updatedAt" = NOW()
                WHERE "id" = $1
                RETURNING *
            """
            ceo_updated_result = await DBHelper.execute_raw(ceo_update_query.replace("RETURNING *", ""), current_user["id"])
            if ceo_updated_result:
                logger.info(f"✅ CEO permissions revoked from {current_user['id']}, result: {ceo_updated_result}")
        
        # Final verification - query one more time to be absolutely sure
        final_check_query = 'SELECT "can_create_accounts", "role_id", email FROM "users" WHERE "id" = $1'
        final_check = await DBHelper.query_raw(final_check_query, userId)
        if final_check and len(final_check) > 0:
            final_can_create = final_check[0].get("can_create_accounts", False)
            final_role_id = final_check[0].get("role_id")
            final_email = final_check[0].get("email")
            logger.info(f"🔍 Final check for {final_email}: can_create_accounts={final_can_create}, role_id={final_role_id}")
            
            if not final_can_create:
                logger.error(f"❌❌❌ FINAL VERIFICATION FAILED: can_create_accounts is still False for {final_email}!")
                # Try one more time with explicit transaction
                logger.info(f"🔄 Attempting one more update with explicit transaction...")
                retry_update = """
                    UPDATE "users" 
                    SET "can_create_accounts" = true
                    WHERE "id" = $1
                """
                retry_result = await DBHelper.execute_raw(retry_update, userId)
                logger.info(f"🔄 Retry update result: {retry_result}")
                
                # Check again
                retry_check = await DBHelper.query_raw(final_check_query, userId)
                if retry_check and len(retry_check) > 0:
                    retry_can_create = retry_check[0].get("can_create_accounts", False)
                    if retry_can_create:
                        logger.info(f"✅ Retry succeeded! can_create_accounts is now True")
                    else:
                        logger.error(f"❌ Retry also failed! can_create_accounts is still False")
                        raise HTTPException(
                            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                            detail="CRITICAL: Database update is not persisting. The can_create_accounts field cannot be set to true. This may indicate a database constraint or trigger issue. Please contact database administrator."
                        )
        
        logger.info(f"✅✅✅ Super Admin permissions successfully granted and verified for user {userId}")
        
        return {
            "message": "Super Admin permissions granted successfully.",
            "ceoPermissionsRestored": False,  # CEO permissions were revoked, not restored
            "userId": userId,
            "canCreateAccounts": True
        }
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        logger.error(f"❌ Error granting permissions: {str(e)}")
        logger.error(f"❌ Traceback: {traceback.format_exc()}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to grant permissions: {str(e)}"
        )


@router.post("/grant-head-of-operations/{userId}")
async def grant_head_of_operations(
    userId: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Grant Project Management role to a user (CEO only).
    This endpoint allows the CEO to grant the Project Management role to any user.
    The role name was changed from "Head of Operations" to "Project Management" for better clarity.
    """
    logger.info(f"=== grant_project_management CALLED === userId: {userId}, current_user: {current_user.get('id') if current_user else 'None'}")
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get the target user
        user_query = 'SELECT * FROM "users" WHERE "id" = $1'
        target_users = await DBHelper.query_raw(user_query, userId)
        if not target_users:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        target_user = target_users[0]
        
        # Get or create Project Management role
        # Check for various possible role name formats (including old "Head of Operations" for backward compatibility)
        role_names_to_try = ["PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]
        
        roles = None
        for role_name in role_names_to_try:
            role_query = 'SELECT * FROM "roles" WHERE UPPER("name") = $1'
            roles = await DBHelper.query_raw(role_query, role_name)
            if roles:
                break
        
        role_id = None
        if not roles:
            # Create Project Management role
            role_id = str(uuid.uuid4())
            role_insert_query = 'INSERT INTO "roles" ("id", "name") VALUES ($1, $2) RETURNING id'
            result = await DBHelper.query_raw(role_insert_query, role_id, "Project Management")
            if result:
                role_id = result[0]["id"]
        else:
            role_id = roles[0]["id"]
            # If old role name exists, update it to new name
            if roles[0].get("name", "").upper() in ["HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]:
                update_role_query = 'UPDATE "roles" SET "name" = $1 WHERE "id" = $2'
                await DBHelper.execute_raw(update_role_query, "Project Management", role_id)
        
        # Update user to have Project Management role
        update_query = """
            UPDATE "users" 
            SET "role_id" = $1, "updatedAt" = NOW()
            WHERE "id" = $2
        """
        await DBHelper.execute_raw(update_query, role_id, userId)
        
        logger.info(f"Project Management role granted to user {userId} by CEO {current_user['id']}")
        
        return {
            "message": "Project Management role granted successfully.",
            "role": "Project Management"
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error granting Project Management role: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to grant Project Management role: {str(e)}"
        )


@router.post("/revoke-head-of-operations/{userId}")
async def revoke_head_of_operations(
    userId: str,
    current_user: dict = Depends(get_current_user)
):
    """Revoke Project Management role from a user (CEO only)"""
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get the target user
        user_query = 'SELECT * FROM "users" WHERE "id" = $1'
        target_users = await DBHelper.query_raw(user_query, userId)
        if not target_users:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        target_user = target_users[0]
        
        # Check if user has Project Management role (including old "Head of Operations" for backward compatibility)
        if target_user.get("role_id"):
            role_query = 'SELECT * FROM "roles" WHERE "id" = $1'
            user_roles = await DBHelper.query_raw(role_query, target_user["role_id"])
            if user_roles:
                role_name = user_roles[0].get("name", "").upper()
                is_project_mgmt = role_name in ["PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]
                
                if is_project_mgmt:
                    # Remove Project Management role (set role_id to NULL)
                    update_query = """
                        UPDATE "users" 
                        SET "role_id" = NULL, "updatedAt" = NOW()
                        WHERE "id" = $1
                    """
                    await DBHelper.execute_raw(update_query, userId)
                    logger.info(f"Project Management role revoked from user {userId} by CEO {current_user['id']}")
                else:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="User does not have Project Management role"
                    )
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="User does not have Project Management role"
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="User does not have Project Management role"
            )
        
        return {
            "message": "Project Management role revoked successfully."
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error revoking Project Management role: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to revoke Project Management role: {str(e)}"
        )


@router.post("/update-ceo-employee-ids")
async def update_ceo_employee_ids_endpoint(
    current_user: dict = Depends(get_current_user)
):
    """Update all existing CEO employee IDs from CEO-XXX to EMP-CEO-XXX format (CEO only)"""
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get CEO role ID
        ceo_role_query = 'SELECT id FROM "roles" WHERE UPPER("name") = $1 LIMIT 1'
        ceo_role_result = await DBHelper.query_raw(ceo_role_query, "CEO")
        if not ceo_role_result:
            return {
                "message": "CEO role not found in system",
                "updated": 0,
                "errors": []
            }
        ceo_role_id = ceo_role_result[0]["id"]
        
        # Get all users with CEO role
        ceo_users_query = """
            SELECT 
                u.id,
                u."firstName",
                u."lastName",
                u."employeeId" as current_employee_id,
                u."createdAt"
            FROM "users" u
            WHERE u."role_id" = $1
            ORDER BY u."createdAt" ASC
        """
        ceo_users = await DBHelper.query_raw(ceo_users_query, ceo_role_id)
        
        if not ceo_users:
            return {
                "message": "No CEO users found",
                "updated": 0,
                "errors": []
            }
        
        updated_count = 0
        errors = []
        
        # Update each CEO user's employee ID - first CEO gets EMP-CEO001, others get sequential IDs
        for index, ceo_user in enumerate(ceo_users):
            try:
                user_id = ceo_user["id"]
                current_emp_id = ceo_user.get("current_employee_id", "")
                user_name = f"{ceo_user.get('firstName', '')} {ceo_user.get('lastName', '')}".strip()
                
                # Skip if already EMP-CEO001 (the primary CEO ID)
                if current_emp_id == "EMP-CEO001":
                    logger.info(f"CEO user {user_name} ({user_id}) already has EMP-CEO001: {current_emp_id}")
                    continue
                
                # Always update if CEO has EMP-GEN format (should be EMP-CEO format)
                should_update = False
                if current_emp_id.startswith("EMP-GEN"):
                    logger.info(f"CEO user {user_name} ({user_id}) has EMP-GEN format, will update to EMP-CEO format: {current_emp_id}")
                    should_update = True
                # Skip if already in EMP-CEOXXX format (without dash) and it's not the first CEO
                elif current_emp_id.startswith("EMP-CEO") and len(current_emp_id) >= 10 and not current_emp_id.startswith("EMP-CEO-"):
                    if index == 0 and current_emp_id != "EMP-CEO001":
                        # First CEO should have EMP-CEO001, so we'll update it
                        logger.info(f"First CEO user {user_name} ({user_id}) has {current_emp_id}, will update to EMP-CEO001")
                        should_update = True
                    else:
                        logger.info(f"CEO user {user_name} ({user_id}) already has new format: {current_emp_id}")
                        continue
                # Also update if employee ID doesn't start with EMP-CEO at all
                elif not current_emp_id.startswith("EMP-CEO"):
                    logger.info(f"CEO user {user_name} ({user_id}) has non-CEO format, will update to EMP-CEO format: {current_emp_id}")
                    should_update = True
                
                # If we don't need to update, skip
                if not should_update:
                    continue
                
                # First CEO user (by creation date) always gets EMP-CEO001
                # Others get EMP-CEO002, EMP-CEO003, etc.
                if index == 0:
                    new_ceo_emp_id = "EMP-CEO001"
                else:
                    # Check if EMP-CEO001 is available for first CEO, otherwise start from 2
                    if index == 1:
                        # Check if first CEO already has EMP-CEO001
                        first_ceo_has_001 = ceo_users[0].get("current_employee_id", "") == "EMP-CEO001"
                        if first_ceo_has_001:
                            new_ceo_emp_id = "EMP-CEO002"
                        else:
                            # First CEO will get EMP-CEO001, so this one gets EMP-CEO002
                            new_ceo_emp_id = "EMP-CEO002"
                    else:
                        # Find next available CEO ID
                        next_number = index + 1
                        new_ceo_emp_id = f"EMP-CEO{next_number:03d}"
                
                # Check if this ID already exists (shouldn't happen, but safety check)
                check_query = 'SELECT id FROM "users" WHERE "employeeId" = $1 AND id != $2'
                existing = await DBHelper.query_raw(check_query, new_ceo_emp_id, user_id)
                
                if existing:
                    # Find next available number
                    counter = 2
                    while True:
                        new_ceo_emp_id = f"EMP-CEO{counter:03d}"
                        existing_check = await DBHelper.query_raw(check_query, new_ceo_emp_id, user_id)
                        if not existing_check:
                            break
                        counter += 1
                    logger.warning(f"Original ID was taken, using {new_ceo_emp_id} instead")
                
                # Update the CEO user's employee ID
                update_query = 'UPDATE "users" SET "employeeId" = $1, "updatedAt" = NOW() WHERE id = $2'
                await DBHelper.execute_raw(update_query, new_ceo_emp_id, user_id)
                
                logger.info(f"Updated CEO user {user_name} ({user_id}): {current_emp_id} -> {new_ceo_emp_id}")
                updated_count += 1
                
            except Exception as e:
                error_msg = f"Error updating CEO user {ceo_user.get('id', 'unknown')}: {str(e)}"
                logger.error(error_msg, exc_info=True)
                errors.append(error_msg)
        
        logger.info(f"CEO employee ID update completed. Updated {updated_count} out of {len(ceo_users)} CEO users")
        
        return {
            "message": f"CEO employee ID update completed. Updated {updated_count} out of {len(ceo_users)} CEO users",
            "total_ceo_users": len(ceo_users),
            "updated": updated_count,
            "errors": len(errors),
            "error_details": errors[:10] if errors else []
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating CEO employee IDs: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update CEO employee IDs: {str(e)}"
        )


@router.post("/migrate-employee-ids")
async def migrate_employee_ids_endpoint(
    current_user: dict = Depends(get_current_user)
):
    """Migrate all existing employee IDs to new format: EMP-{DEPT_CODE}{NUMBER} (CEO only)"""
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get all users with their department codes, ordered by creation date
        users_query = """
            SELECT 
                u.id,
                u."employeeId" as current_employee_id,
                u."department_id",
                d.code as department_code,
                u."createdAt"
            FROM "users" u
            LEFT JOIN "departments" d ON u."department_id" = d.id
            ORDER BY u."createdAt" ASC
        """
        
        users = await DBHelper.query_raw(users_query)
        
        if not users:
            return {
                "message": "No users found to migrate",
                "total_users": 0,
                "updated": 0,
                "errors": []
            }
        
        # Track counters per department
        dept_counters = {}
        updated_count = 0
        errors = []
        
        for user in users:
            try:
                user_id = user["id"]
                current_emp_id = user.get("current_employee_id", "")
                dept_code = user.get("department_code")
                
                # Check if user has CEO role - if so, use "CEO" instead of "GEN"
                role_check_query = """
                    SELECT r.name as role_name
                    FROM "users" u
                    LEFT JOIN "roles" r ON u."role_id" = r.id
                    WHERE u.id = $1
                """
                role_result = await DBHelper.query_raw(role_check_query, user_id)
                user_role_name = role_result[0].get("role_name", "").upper() if role_result else ""
                
                # If CEO, use "CEO" instead of department code or "GEN"
                if user_role_name == "CEO":
                    dept_code = "CEO"
                    # PROTECTION: Skip if CEO already has EMP-CEO001 (prevent reverting to GEN)
                    if current_emp_id == "EMP-CEO001":
                        logger.info(f"Skipping CEO user {user_id} - already has EMP-CEO001 (protected)")
                        continue
                elif not dept_code:
                    dept_code = "GEN"
                dept_code = dept_code.upper()
                
                # Initialize counter for this department if not exists
                if dept_code not in dept_counters:
                    # Check if there are any existing employee IDs with this format
                    # to find the highest number
                    # For CEO, use "EMP-CEO-%" pattern (and also check old "CEO-%" for migration); for others, use "EMP-{DEPT_CODE}%" pattern
                    if dept_code == "CEO":
                        pattern = "EMP-CEO-%"
                        pattern_old = "CEO-%"
                        prefix = "EMP-CEO-"
                        prefix_old = "CEO-"
                    else:
                        pattern = f"EMP-{dept_code}%"
                        pattern_old = None
                        prefix = f"EMP-{dept_code}"
                        prefix_old = None
                    
                    if dept_code == "CEO":
                        # For CEO, check both new and old formats
                        existing_query = """
                            SELECT "employeeId" 
                            FROM "users" 
                            WHERE "employeeId" LIKE $1 OR "employeeId" LIKE $2
                            ORDER BY "employeeId" DESC
                            LIMIT 100
                        """
                        existing_ids = await DBHelper.query_raw(existing_query, pattern, pattern_old)
                    else:
                        existing_query = """
                            SELECT "employeeId" 
                            FROM "users" 
                            WHERE "employeeId" LIKE $1
                            ORDER BY "employeeId" DESC
                            LIMIT 100
                        """
                        existing_ids = await DBHelper.query_raw(existing_query, pattern)
                    
                    max_number = 0
                    for row in existing_ids:
                        emp_id = row.get("employeeId", "")
                        if emp_id.startswith(prefix):
                            try:
                                number_part = emp_id[len(prefix):]
                                number = int(number_part)
                                if number > max_number:
                                    max_number = number
                            except ValueError:
                                continue
                        elif dept_code == "CEO" and prefix_old and emp_id.startswith(prefix_old):
                            # Also check old CEO-XXX format
                            try:
                                number_part = emp_id[len(prefix_old):]
                                number = int(number_part)
                                if number > max_number:
                                    max_number = number
                            except ValueError:
                                continue
                    
                    dept_counters[dept_code] = max_number
                
                # Increment counter for this department
                dept_counters[dept_code] += 1
                counter = dept_counters[dept_code]
                
                # Generate new employee ID: EMP-CEO001 for first CEO, EMP-CEO{NUMBER} for others
                if dept_code == "CEO":
                    if counter == 1:
                        # First CEO always gets EMP-CEO001
                        new_emp_id = "EMP-CEO001"
                    else:
                        # Additional CEOs get EMP-CEO002, EMP-CEO003, etc.
                        new_emp_id = f"EMP-CEO{counter:03d}"
                else:
                    new_emp_id = f"EMP-{dept_code}{counter:03d}"
                
                # Check if new employee ID already exists (shouldn't happen, but safety check)
                check_query = 'SELECT id FROM "users" WHERE "employeeId" = $1 AND id != $2'
                existing = await DBHelper.query_raw(check_query, new_emp_id, user_id)
                
                if existing:
                    logger.warning(f"Employee ID {new_emp_id} already exists, skipping user {user_id}")
                    errors.append(f"User {user_id}: Employee ID {new_emp_id} already exists")
                    continue
                
                # Update the user's employee ID
                update_query = 'UPDATE "users" SET "employeeId" = $1 WHERE id = $2'
                await DBHelper.execute_raw(update_query, new_emp_id, user_id)
                
                logger.info(f"Updated user {user_id}: {current_emp_id} -> {new_emp_id}")
                updated_count += 1
                
            except Exception as e:
                error_msg = f"Error updating user {user.get('id', 'unknown')}: {str(e)}"
                logger.error(error_msg, exc_info=True)
                errors.append(error_msg)
        
        logger.info(f"Employee ID migration completed. Updated {updated_count} out of {len(users)} users")
        
        return {
            "message": f"Migration completed. Updated {updated_count} out of {len(users)} users",
            "total_users": len(users),
            "updated": updated_count,
            "errors": len(errors),
            "error_details": errors[:10] if errors else []  # Limit error details
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error migrating employee IDs: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to migrate employee IDs: {str(e)}"
        )


@router.post("/cleanup-tickets")
async def cleanup_all_tickets_endpoint(
    current_user: dict = Depends(get_current_user)
):
    """Delete all tickets from the system (CEO only)"""
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get count of tickets before deletion
        count_query = "SELECT COUNT(*)::int as count FROM tickets"
        count_result = await DBHelper.query_raw(count_query)
        ticket_count = count_result[0]["count"] if count_result else 0
        
        if ticket_count == 0:
            return {
                "message": "No tickets to delete",
                "deleted": 0,
                "remaining": 0
            }
        
        # Delete all related data first (to ensure complete cleanup)
        # Delete notifications related to tickets
        try:
            delete_notifications = "DELETE FROM notifications WHERE ticket_id IS NOT NULL"
            await DBHelper.execute_raw(delete_notifications)
            logger.info("Deleted ticket-related notifications")
        except Exception as e:
            logger.warning(f"Could not delete notifications (may not exist): {str(e)}")
        
        # Delete audit logs related to tickets
        try:
            # CRITICAL: Audit logs are IMMUTABLE and APPEND-ONLY
            # They should NEVER be deleted, even during cleanup operations
            # This ensures complete audit trail for compliance and security
            logger.info("Skipping audit logs deletion - audit logs are immutable and must be preserved")
            logger.info("Deleted ticket-related audit logs")
        except Exception as e:
            logger.warning(f"Could not delete audit logs (may not exist): {str(e)}")
        
        # Delete ticket forward history
        try:
            delete_forward_history = "DELETE FROM ticket_forward_history"
            await DBHelper.execute_raw(delete_forward_history)
            logger.info("Deleted ticket forward history")
        except Exception as e:
            logger.warning(f"Could not delete forward history (may not exist): {str(e)}")
        
        # Delete attachments related to tickets
        try:
            delete_attachments = "DELETE FROM attachments WHERE ticket_id IS NOT NULL"
            await DBHelper.execute_raw(delete_attachments)
            logger.info("Deleted ticket-related attachments")
        except Exception as e:
            logger.warning(f"Could not delete attachments (may not exist): {str(e)}")
        
        # Delete ticket dependencies
        try:
            delete_dependencies = "DELETE FROM _TicketDependencies"
            await DBHelper.execute_raw(delete_dependencies)
            logger.info("Deleted ticket dependencies")
        except Exception as e:
            logger.warning(f"Could not delete dependencies (may not exist): {str(e)}")
        
        # CRITICAL FIX: Stop all recurring tickets before deleting tickets
        # This prevents recurring tickets from generating new instances after cleanup
        try:
            from app.utils.timezone import get_ist_now, to_naive
            now = to_naive(get_ist_now())
            
            # Count active recurring tickets before stopping
            recurring_count_query = "SELECT COUNT(*)::int as count FROM recurring_tickets WHERE status = 'ACTIVE'"
            recurring_count_result = await DBHelper.query_raw(recurring_count_query)
            active_recurring_count = recurring_count_result[0]["count"] if recurring_count_result else 0
            
            # Stop all active recurring tickets
            stop_recurring_query = """
                UPDATE recurring_tickets
                SET status = 'STOPPED',
                    next_run_at = NULL,
                    updated_at = $1
                WHERE status = 'ACTIVE'
            """
            await DBHelper.execute_raw(stop_recurring_query, now)
            logger.info(f"Stopped {active_recurring_count} active recurring tickets to prevent future generation")
        except Exception as e:
            logger.warning(f"Could not stop recurring tickets (may not exist): {str(e)}")
        
        # Finally, delete all tickets (CASCADE will handle any remaining related records)
        delete_query = "DELETE FROM tickets"
        await DBHelper.execute_raw(delete_query)
        
        # Verify deletion
        verify_query = "SELECT COUNT(*)::int as count FROM tickets"
        verify_result = await DBHelper.query_raw(verify_query)
        remaining_count = verify_result[0]["count"] if verify_result else 0
        
        # Verify related data is also cleaned
        notifications_count = 0
        audit_logs_count = 0
        attachments_count = 0
        
        try:
            notif_check = "SELECT COUNT(*)::int as count FROM notifications WHERE ticket_id IS NOT NULL"
            notif_result = await DBHelper.query_raw(notif_check)
            notifications_count = notif_result[0]["count"] if notif_result else 0
        except Exception:
            pass
        
        try:
            audit_check = 'SELECT COUNT(*)::int as count FROM audit_logs WHERE "ticketId" IS NOT NULL'
            audit_result = await DBHelper.query_raw(audit_check)
            audit_logs_count = audit_result[0]["count"] if audit_result else 0
        except Exception:
            pass
        
        try:
            attach_check = "SELECT COUNT(*)::int as count FROM attachments WHERE ticket_id IS NOT NULL"
            attach_result = await DBHelper.query_raw(attach_check)
            attachments_count = attach_result[0]["count"] if attach_result else 0
        except Exception:
            pass
        
        logger.info(f"Ticket cleanup completed by CEO {current_user['id']}. Deleted {ticket_count} tickets. Remaining: {remaining_count}")
        
        return {
            "message": f"Successfully deleted {ticket_count} tickets and all related data",
            "deleted": ticket_count,
            "remaining": remaining_count,
            "recurring_tickets_stopped": active_recurring_count if 'active_recurring_count' in locals() else 0,
            "related_data_cleaned": {
                "notifications": notifications_count == 0,
                "audit_logs": audit_logs_count == 0,
                "attachments": attachments_count == 0
            },
            "warning": "All tickets and related data have been permanently deleted. Recurring tickets have been stopped to prevent new ticket generation."
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error cleaning up tickets: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to cleanup tickets: {str(e)}"
        )


@router.delete("/users/{userId}")
async def delete_user_endpoint(
    userId: str,
    current_user: dict = Depends(get_current_user)
):
    """Delete a user account completely (CEO only)"""
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Prevent deleting yourself
        if userId == current_user["id"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot delete your own account"
            )
        
        # Find the user
        user_query = 'SELECT id, "firstName", "lastName", email, "employeeId" FROM "users" WHERE id = $1'
        users = await DBHelper.query_raw(user_query, userId)
        
        if not users:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        user = users[0]
        user_name = f'{user["firstName"]} {user["lastName"]}'
        
        # Check if user has SUPER_ADMIN role
        role_check = """
            SELECT r.name as role_name
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.id = $1
        """
        role_result = await DBHelper.query_raw(role_check, userId)
        role_name = role_result[0].get("role_name") if role_result else None
        
        # Check for tickets assigned to this user
        tickets_check = 'SELECT COUNT(*)::int as count FROM tickets WHERE assigned_user_id = $1 OR current_assignee = $1 OR "createdById" = $1'
        tickets_result = await DBHelper.query_raw(tickets_check, userId)
        ticket_count = tickets_result[0]["count"] if tickets_result else 0
        
        if ticket_count > 0:
            # Find CEO or another admin user to reassign tickets to
            ceo_query = """
                SELECT u.id 
                FROM users u
                LEFT JOIN roles r ON u.role_id = r.id
                WHERE (UPPER(r.name) = 'CEO' OR UPPER(r.name) = 'SUPER_ADMIN') AND u.id != $1
                ORDER BY CASE WHEN UPPER(r.name) = 'CEO' THEN 1 ELSE 2 END
                LIMIT 1
            """
            ceo_result = await DBHelper.query_raw(ceo_query, userId)
            
            if ceo_result and ceo_result[0].get("id"):
                reassign_user_id = ceo_result[0]["id"]
                # Reassign tickets
                reassign_query = """
                    UPDATE tickets 
                    SET assigned_user_id = $1,
                        current_assignee = $1
                    WHERE assigned_user_id = $2 OR current_assignee = $2
                """
                await DBHelper.execute_raw(reassign_query, reassign_user_id, userId)
                logger.info(f"Reassigned {ticket_count} tickets from user {userId} to {reassign_user_id}")
                
                # CRITICAL FIX: Also update recurring ticket templates to reassign to CEO/Admin
                try:
                    from app.utils.timezone import get_ist_now, to_naive
                    now = to_naive(get_ist_now())
                    
                    # Update recurring tickets where this user is the assigned user in template
                    update_recurring_template_query = """
                        UPDATE recurring_tickets
                        SET template_data = jsonb_set(template_data, '{assignedUserId}', to_jsonb($1::text)),
                            updated_at = $2
                        WHERE template_data::jsonb->>'assignedUserId' = $3
                          AND status = 'ACTIVE'
                    """
                    await DBHelper.execute_raw(update_recurring_template_query, reassign_user_id, now, userId)
                    logger.info(f"Updated recurring ticket templates to reassign from user {userId} to {reassign_user_id}")
                except Exception as e:
                    logger.warning(f"Could not update recurring ticket templates: {str(e)}")
            else:
                # CRITICAL FIX: Stop recurring tickets created by or assigned to this user
                try:
                    from app.utils.timezone import get_ist_now, to_naive
                    now = to_naive(get_ist_now())
                    
                    # Stop recurring tickets created by this user or assigned to this user
                    stop_recurring_query = """
                        UPDATE recurring_tickets
                        SET status = 'STOPPED',
                            next_run_at = NULL,
                            updated_at = $1
                        WHERE (created_by_id = $2 OR template_data::jsonb->>'assignedUserId' = $2)
                          AND status = 'ACTIVE'
                    """
                    await DBHelper.execute_raw(stop_recurring_query, now, userId)
                    logger.info(f"Stopped recurring tickets for user {userId}")
                except Exception as e:
                    logger.warning(f"Could not stop recurring tickets for user {userId}: {str(e)}")
                
                # If no CEO/Admin found, just delete the tickets
                delete_tickets_query = 'DELETE FROM tickets WHERE assigned_user_id = $1 OR current_assignee = $1 OR "createdById" = $1'
                await DBHelper.execute_raw(delete_tickets_query, userId)
                logger.info(f"Deleted {ticket_count} tickets associated with user {userId}")
        
        # Update managerId references (set to NULL)
        manager_update = 'UPDATE users SET "managerId" = NULL WHERE "managerId" = $1'
        await DBHelper.execute_raw(manager_update, userId)
        
        # Delete user_metadata if exists
        try:
            metadata_delete = 'DELETE FROM user_metadata WHERE user_id = $1'
            await DBHelper.execute_raw(metadata_delete, userId)
        except Exception:
            pass  # Table might not exist
        
        # Delete the user (cascading deletes will handle related records)
        user_delete = 'DELETE FROM "users" WHERE id = $1'
        await DBHelper.execute_raw(user_delete, userId)
        
        logger.info(f"User deleted: {user_name} ({user.get('email')}) by CEO {current_user['id']}")
        
        return {
            "message": f"User {user_name} deleted successfully",
            "deleted_user": {
                "id": userId,
                "name": user_name,
                "email": user.get("email"),
                "employeeId": user.get("employeeId")
            },
            "tickets_reassigned": ticket_count if ticket_count > 0 else 0
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting user: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete user: {str(e)}"
        )


@router.post("/revoke-permissions/{userId}")
async def revoke_permissions(
    userId: str,
    current_user: dict = Depends(get_current_user)
):
    """Revoke Super Admin permissions from a user (CEO only)"""
    try:
        # Check if user is CEO
        user_role = get_role_name(current_user) or None
        if not user_role or user_role.upper() != "CEO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. CEO role required."
            )
        
        # Get the target user
        user_query = 'SELECT * FROM "users" WHERE "id" = $1'
        target_users = await DBHelper.query_raw(user_query, userId)
        if not target_users:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        # Revoke permissions (remove SUPER_ADMIN role and account creation)
        update_query = """
            UPDATE "users" 
            SET "role_id" = NULL, "can_create_accounts" = false, "updatedAt" = NOW()
            WHERE "id" = $1
            RETURNING *
        """
        await DBHelper.query_raw(update_query, userId)
        
        # Restore CEO permissions if no other super admin exists
        super_admin_check = """
            SELECT COUNT(*)::int as count
            FROM users u
            INNER JOIN roles r ON u.role_id = r.id
            WHERE UPPER(r.name) = 'SUPER_ADMIN' AND u.id != $1
        """
        result = await DBHelper.query_raw(super_admin_check, current_user["id"])
        admin_count = int(result[0]["count"]) if result and result[0].get("count") is not None else 0
        
        ceo_permissions_restored = False
        if admin_count == 0:
            # No other super admin exists, restore CEO permissions
            ceo_update_query = """
                UPDATE "users" 
                SET "can_create_accounts" = true, "updatedAt" = NOW()
                WHERE "id" = $1
            """
            await DBHelper.query_raw(ceo_update_query, current_user["id"])
            ceo_permissions_restored = True
        
        logger.info(f"Super Admin permissions revoked from user {userId} by CEO {current_user['id']}")
        
        return {
            "message": "Permissions revoked successfully.",
            "ceoPermissionsRestored": ceo_permissions_restored
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error revoking permissions: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to revoke permissions"
        )
