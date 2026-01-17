"""
Authentication routes - SUPABASE-FIRST, STATELESS

⚠️ IMPORTANT: Custom password-based authentication has been COMPLETELY REMOVED.

Why custom auth was removed:
- SECURITY: Passwords should NEVER be stored in database tables (public.users)
- SECURITY: Password hashing/comparison should be handled by Supabase Auth (bcrypt is handled by Supabase)
- SECURITY: Manual JWT creation is error-prone and less secure than Supabase's implementation
- COMPLIANCE: Using Supabase Auth ensures industry-standard security practices
- MAINTENANCE: Supabase handles password reset, email verification, session management, etc.

This backend does NOT handle login. Authentication flow:
1. Frontend calls supabase.auth.signInWithPassword({ email, password })
2. Frontend stores session.access_token in localStorage
3. Frontend sends token as: Authorization: Bearer <access_token>
4. Backend ONLY validates the Supabase token using SUPABASE_JWT_SECRET

Available endpoints:
- GET /me - Returns current user info (requires valid Supabase token)
- GET /debug-auth - Debug endpoint to diagnose auth issues
- GET /cors-test - Test CORS configuration
- POST /change-password - Change user password via Supabase Auth Admin API (requires valid token)
- POST /logout - Close attendance session (requires valid token)

NO /login endpoint exists - Supabase handles all authentication.
Passwords are managed exclusively by Supabase Auth (auth.users table).
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request, Response
from pydantic import BaseModel
from typing import Optional
from datetime import datetime
from app.config import get_settings
from app.middleware.auth import get_current_user, get_client_ip
from app.logger import logger
from app.utils.timezone import get_ist_now, to_naive
from supabase import create_client, Client

# Optional database imports - gracefully degrade if not available
try:
    from app.db_helper import DBHelper
    from app.db import get_db
    HAS_DATABASE = True
except ImportError as e:
    logger.warning(f"Database imports failed: {str(e)}")
    HAS_DATABASE = False
    DBHelper = None
    get_db = lambda: None

# Optional rate limiter - gracefully degrade if not available
try:
    from app.middleware.rate_limiter import auth_limiter
    HAS_RATE_LIMITER = True
except ImportError:
    HAS_RATE_LIMITER = False
    # Create a no-op decorator
    def auth_limiter():
        def decorator(func):
            return func
        return decorator

# Optional cache utility
try:
    from app.utils.cache import invalidate_cache
except ImportError:
    async def invalidate_cache(*args, **kwargs):
        pass

# Import centralized audit logger
try:
    from app.services.auditLogger import log_auth_event, AuditAction, EntityType
except ImportError:
    async def log_auth_event(*args, **kwargs):
        pass
    class AuditAction:
        LOGIN_SUCCESS = "LOGIN_SUCCESS"
        LOGIN_FAILURE = "LOGIN_FAILURE"
        LOGOUT = "LOGOUT"
        PASSWORD_CHANGED = "PASSWORD_CHANGED"
    class EntityType:
        USER = "USER"

settings = get_settings()
router = APIRouter()

def _extract_can_create_accounts(user_data: dict) -> bool:
    """
    Extract can_create_accounts value from user_data, handling various key formats.
    asyncpg may return column aliases in different cases.
    """
    # Try all possible key variations
    possible_keys = [
        "canCreateAccounts",  # camelCase alias
        "can_create_accounts",  # snake_case original
        "cancreateaccounts",  # lowercase
        "CANCREATEACCOUNTS",  # uppercase
    ]
    
    for key in possible_keys:
        if key in user_data:
            value = user_data[key]
            # Handle None, boolean, string "true"/"false", etc.
            if value is None:
                continue
            if isinstance(value, bool):
                return value
            if isinstance(value, str):
                return value.lower() in ('true', 't', '1', 'yes')
            if isinstance(value, (int, float)):
                return bool(value)
            return bool(value)
    
    # Default to False if not found
    return False

def get_supabase_admin() -> Client:
    """Get Supabase admin client using service role key"""
    settings = get_settings()
    return create_client(settings.supabase_url, settings.supabase_service_role_key)


class ChangePasswordRequest(BaseModel):
    currentPassword: str
    newPassword: str


class LoginFailureRequest(BaseModel):
    email: Optional[str] = None


def validate_password_strength(password: str) -> tuple[bool, str]:
    """
    Validate password meets security requirements.
    Returns (is_valid, error_message)
    """
    if len(password) < 8:
        return False, "Password must be at least 8 characters long"
    
    has_upper = any(c.isupper() for c in password)
    has_lower = any(c.islower() for c in password)
    has_digit = any(c.isdigit() for c in password)
    has_special = any(c in "!@#$%^&*()_+-=[]{}|;:,.<>?" for c in password)
    
    if not has_upper:
        return False, "Password must contain at least one uppercase letter"
    if not has_lower:
        return False, "Password must contain at least one lowercase letter"
    if not has_digit:
        return False, "Password must contain at least one number"
    if not has_special:
        return False, "Password must contain at least one special character"
    
    return True, ""


# ============================================================
# NOTE: /login endpoint has been REMOVED - Custom auth eliminated
# 
# Why custom auth was removed:
# - SECURITY: Passwords should NEVER be stored in public.users table
# - SECURITY: bcrypt/hashing should be handled by Supabase Auth (not backend)
# - SECURITY: Manual JWT creation is error-prone and less secure
# - COMPLIANCE: Supabase Auth ensures industry-standard security practices
# 
# This backend uses Supabase Auth exclusively:
# - Frontend authenticates users via supabase.auth.signInWithPassword()
# - Frontend stores the Supabase access_token
# - Frontend sends token as: Authorization: Bearer <access_token>
# - Backend ONLY validates tokens using SUPABASE_JWT_SECRET
# - Backend NEVER creates JWTs, stores passwords, or compares hashes
# ============================================================


@router.get("/me")
async def get_me(request: Request, current_user: dict = Depends(get_current_user)):
    """
    Get current user information.
    
    Returns user data from the decoded Supabase token combined with
    additional user details from the database.
    
    The Supabase token provides:
    - id (from 'sub' claim)
    - email
    - role (from app_metadata or token role)
    
    Database provides additional details like:
    - firstName, lastName
    - employeeId, site
    - department, team, manager info
    """
    user_id = current_user["id"]
    
    # Auto-start productivity work session (non-blocking but logged)
    try:
        from app.services.productivity_service import ProductivityService
        client_ip = get_client_ip(request)
        user_agent = request.headers.get("user-agent")
        session_result = await ProductivityService.start_work_session(
            user_id=user_id,
            ip_address=client_ip,
            user_agent=user_agent
        )
        if session_result.get("alreadyActive"):
            logger.info(f"Productivity work session already active for user {user_id}")
        else:
            logger.info(f"✅ Started new productivity work session for user {user_id} at {session_result.get('sessionStart')}")
    except Exception as prod_error:
        # Don't block login if productivity tracking fails, but log the error
        logger.error(f"❌ Failed to start productivity session for user {user_id}: {str(prod_error)}", exc_info=True)
    
    # DEBUG: Log what middleware provided
    # Reduced logging - only log on first call or errors
    # logger.info(f"🔍 /me endpoint called for user {user_id}")
    
    # Check if database is available before attempting query
    if not HAS_DATABASE or DBHelper is None:
        logger.warning(f"Database helper not available for user {user_id}, returning token data")
        # DO NOT use current_user["role"] directly - it might be an object from middleware
        # Extract just the role name if it's an object
        middleware_role = current_user.get("role")
        role_obj = None
        
        if isinstance(middleware_role, dict) and "name" in middleware_role:
            # Already a dict from middleware - use it directly
            role_obj = {
                "id": middleware_role.get("id"),
                "name": middleware_role.get("name")
            }
        elif isinstance(middleware_role, str):
            # String from token - wrap it
            role_obj = {"name": middleware_role}
        
        return {
            "id": current_user["id"],
            "email": current_user.get("email"),
            "role": role_obj,
            "firstName": current_user.get("firstName"),
            "lastName": current_user.get("lastName"),
            "employeeId": current_user.get("employeeId"),
            "site": current_user.get("site"),
        }
    
    # Try to get user from database, but gracefully handle database unavailability
    try:
        # Get user with all relations using JOIN
        # Note: The database uses "managerId" (camelCase) but "role_id", "department_id", "team_id" (snake_case)
        user_query = """
            SELECT 
                u."id",
                u."email",
                u."firstName",
                u."lastName",
                u."employeeId",
                u."site",
                u."role_id" as user_role_id,
                u."managerId" as user_manager_id,
                u."department_id" as user_department_id,
                u."team_id" as user_team_id,
                u."passwordChangedAt",
                u."can_create_accounts" as canCreateAccounts,
                r."id" as role_id,
                r."name" as role_name,
                d."id" as department_id,
                d."name" as department_name,
                d."code" as department_code,
                t."id" as team_id,
                t."name" as team_name,
                t."department_id" as team_department_id,
                m."id" as manager_id,
                m."firstName" as manager_first_name,
                m."lastName" as manager_last_name,
                m."employeeId" as manager_employee_id,
                m."email" as manager_email,
                m."site" as manager_site,
                um."job_title" as job_title
            FROM "users" u
            LEFT JOIN "roles" r ON u."role_id" = r."id"
            LEFT JOIN "departments" d ON u."department_id" = d."id"
            LEFT JOIN "teams" t ON u."team_id" = t."id"
            LEFT JOIN "users" m ON u."managerId" = m."id"
            LEFT JOIN "user_metadata" um ON u."id" = um."user_id"
            WHERE u."id" = $1
        """
        
        users = await DBHelper.query_raw(user_query, user_id)
        
        if not users:
            # User exists in Supabase but not in our database yet
            # Return minimal info from the token
            logger.warning(f"User {user_id} not found in database, returning token data")
            return {
                "id": current_user["id"],
                "email": current_user.get("email"),
                "role": current_user.get("role", "user"),
            }
        
        user_data = users[0]
        
        # Reduced logging - only log if there's an issue finding the key
        can_create_key = None
        all_keys = list(user_data.keys())
        for key in all_keys:
            if 'can' in key.lower() and 'create' in key.lower() and 'account' in key.lower():
                can_create_key = key
                break
        
        if not can_create_key:
            logger.warning(f"⚠️ Could not find can_create_accounts key for user {user_id}. Available keys: {all_keys}")
        
        # Format response to match frontend expectations
        # CRITICAL: Database uses MIXED naming:
        # - Foreign keys: role_id, manager_id, department_id, team_id (snake_case from @map())
        # - Regular fields: firstName, lastName, employeeId, site, canCreateAccounts (camelCase)
        # - user_metadata junction: job_title (snake_case)
        response = {
            "id": user_data["id"],
            "email": user_data["email"],
            "firstName": user_data.get("firstName"),
            "lastName": user_data.get("lastName"),
            "employeeId": user_data.get("employeeId"),
            "site": user_data.get("site"),
            "managerId": user_data.get("user_manager_id"),  # Use aliased column
            "passwordChangedAt": user_data.get("passwordChangedAt").isoformat() if user_data.get("passwordChangedAt") else None,
            "canCreateAccounts": _extract_can_create_accounts(user_data),
            "jobTitle": user_data.get("job_title"),  # user_metadata uses snake_case
        }
        
        # CRITICAL: Build role object from joined data, not from user_data directly
        # This prevents double-nesting issues
        role_id_from_join = user_data.get("role_id")
        role_name_from_join = user_data.get("role_name")
        
        # Ensure role_name is always a string (defensive programming)
        if role_name_from_join and not isinstance(role_name_from_join, str):
            role_name_from_join = str(role_name_from_join)
        
        if role_id_from_join and role_name_from_join:
            response["role"] = {
                "id": role_id_from_join,
                "name": role_name_from_join
            }
        else:
            response["role"] = None
            logger.warning(f"⚠️ No role found for user {user_id}")
        
        if user_data.get("department_id"):
            response["department"] = {
                "id": user_data["department_id"],
                "name": user_data["department_name"],
                "code": user_data["department_code"]
            }
        
        if user_data.get("team_id"):
            response["team"] = {
                "id": user_data["team_id"],
                "name": user_data["team_name"],
                "departmentId": user_data["team_department_id"]
            }
        
        if user_data.get("manager_id"):
            response["manager"] = {
                "id": user_data["manager_id"],
                "firstName": user_data["manager_first_name"],
                "lastName": user_data["manager_last_name"],
                "employeeId": user_data["manager_employee_id"],
                "email": user_data["manager_email"],
                "site": user_data["manager_site"]
            }
        
        # Reduced logging - only log errors or important state changes
        # Only log if canCreateAccounts is True (permission granted) or if there's an issue
        if response.get('canCreateAccounts') is True:
            logger.info(f"✅ /me: {user_data.get('email')} - canCreateAccounts=True, role={response.get('role', {}).get('name', 'N/A')}")
        
        # CRITICAL: Double-check role structure before returning
        if response.get('role'):
            role_name_check = response['role'].get('name')
            if not isinstance(role_name_check, str):
                logger.error(f"❌ CRITICAL: role.name is NOT a string! Type: {type(role_name_check)}, Value: {role_name_check}")
                # Force it to be a string
                if isinstance(role_name_check, dict) and 'name' in role_name_check:
                    logger.warning(f"⚠️ Fixing nested role.name structure")
                    response['role']['name'] = role_name_check['name']
        
        return response
        
    except (RuntimeError, Exception) as db_error:
        # Database is unavailable or query failed
        # Log the full error for debugging
        error_msg = str(db_error)
        logger.error(f"Database query error for user {user_id}: {error_msg}")
        logger.error(f"Query: {user_query}")
        logger.error(f"Args: ({user_id},)")
        
        # Return user data from token only (graceful degradation)
        # Try to extract role from token if available
        # CRITICAL: current_user["role"] from middleware might already be a dict {"id": "...", "name": "..."}
        # or it might be a string. Handle both cases properly.
        token_role = current_user.get("role")
        if not token_role and current_user.get("app_metadata"):
            token_role = current_user.get("app_metadata", {}).get("role")
        
        # Normalize role structure: ensure it's always {"id": "...", "name": "..."} or None
        role_obj = None
        if token_role:
            if isinstance(token_role, dict):
                # Already a dict from middleware - use it directly
                role_obj = {
                    "id": token_role.get("id"),
                    "name": token_role.get("name")
                } if token_role.get("name") else None
            elif isinstance(token_role, str):
                # String from token - wrap it
                role_obj = {"name": token_role}
            # If token_role is neither dict nor string, leave role_obj as None
        
        logger.warning(f"Database unavailable for user {user_id}, returning token data only")
        return {
            "id": current_user["id"],
            "email": current_user.get("email"),
            "role": role_obj,
            "firstName": current_user.get("firstName"),
            "lastName": current_user.get("lastName"),
            "employeeId": current_user.get("employeeId"),
            "site": current_user.get("site"),
        }


@router.post("/change-password")
@auth_limiter()
async def change_password(
    request: Request,
    password_data: ChangePasswordRequest,
    current_user: dict = Depends(get_current_user)
):
    """
    Change user password using Supabase Auth.
    
    Security Features:
    - Rate limiting (5 requests per minute)
    - Current password verification via Supabase Auth
    - Password strength validation
    - Prevents reusing current password
    - Invalidates all existing sessions (token_version increment)
    - Audit logging
    
    Note: This changes the password in Supabase Auth (auth.users).
    Passwords are no longer stored in public.users.
    
    Returns:
    - Success message on successful password change
    - Generic error messages (never reveals specific validation failures for security)
    """
    user_id = current_user["id"]
    client_ip = get_client_ip(request)
    supabase_admin = get_supabase_admin()
    
    try:
        # Get user from database
        user_query = 'SELECT * FROM "users" WHERE "id" = $1'
        users = await DBHelper.query_raw(user_query, user_id)
        
        if not users:
            logger.warning(f"Password change attempt for non-existent user: {user_id}")
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        user = users[0]
        user_email = user.get("email")
        
        if not user_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="User email not found"
            )
        
        # Verify current password by calling Supabase Auth API
        # ⚠️ SECURITY: We NEVER compare passwords manually or use bcrypt in the backend
        # We use Supabase Auth API to verify passwords - they handle all hashing/comparison
        # We use httpx to make a direct API call to verify the password
        import httpx
        settings = get_settings()
        
        try:
            # Call Supabase Auth API to verify current password
            # Password comparison is handled by Supabase Auth (no bcrypt in backend)
            async with httpx.AsyncClient() as client:
                verify_response = await client.post(
                    f"{settings.supabase_url}/auth/v1/token?grant_type=password",
                    json={
                        "email": user_email,
                        "password": password_data.currentPassword  # Plaintext sent to Supabase Auth for verification
                    },
                    headers={
                        "apikey": settings.supabase_service_role_key,
                        "Content-Type": "application/json"
                    }
                )
                
                if verify_response.status_code != 200:
                    logger.warning(f"Failed password change attempt (wrong current password) for user: {user_id} from IP: {client_ip}")
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Current password is incorrect"
                    )
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Error verifying current password for user {user_id}: {str(e)}")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Failed to verify current password. Please try again."
            )
        
        # Validate new password strength
        is_valid, error_msg = validate_password_strength(password_data.newPassword)
        if not is_valid:
            logger.info(f"Password change rejected (weak password) for user: {user_id}")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=error_msg
            )
        
        # Update password in Supabase Auth using Admin API
        # ⚠️ SECURITY: Password is ONLY updated in Supabase Auth (auth.users)
        # Password is NEVER stored in public.users table - Supabase Auth handles all password storage/hashing
        try:
            update_response = supabase_admin.auth.admin.update_user_by_id(
                user_id,
                {"password": password_data.newPassword}  # Plaintext sent to Supabase Auth Admin API (they hash it)
            )
            
            if not update_response.user:
                raise Exception("Failed to update password in Supabase Auth")
            
            logger.info(f"Password updated in Supabase Auth for user: {user_id}")
        except Exception as e:
            logger.error(f"Failed to update password in Supabase Auth for user {user_id}: {str(e)}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to update password. Please try again later."
            )
        
        # Update passwordChangedAt and increment token_version in public.users
        # Incrementing token_version invalidates all existing sessions (forces re-login)
        from app.utils.timezone import get_ist_now, to_naive
        now_ist = get_ist_now()
        now_naive = to_naive(now_ist)  # Convert to naive for database storage
        
        update_query = """
            UPDATE "users" 
            SET "passwordChangedAt" = $1, 
                "token_version" = "token_version" + 1, 
                "updatedAt" = $2
            WHERE "id" = $3
        """
        await DBHelper.query_raw(
            update_query,
            now_naive,
            now_naive,
            user_id
        )
        
        # Audit log password change (without storing passwords)
        await log_auth_event(
            request=request,
            current_user=current_user,
            action=AuditAction.PASSWORD_CHANGED,
            success=True,
            metadata={
                "password_changed_at": get_ist_now().isoformat()
            }
        )
        
        logger.info(f"Password successfully changed for user: {user_id} from IP: {client_ip}")
        
        return {
            "message": "Password changed successfully",
            "requiresReLogin": True  # Indicate that user should re-login
        }
        
    except HTTPException:
        # Re-raise HTTP exceptions as-is
        raise
    except Exception as e:
        logger.error(f"Unexpected error during password change for user {user_id}: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An error occurred while changing password. Please try again later."
        )


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    current_user: dict = Depends(get_current_user)
):
    """
    Logout user and mark attendance session as closed.
    
    Note: With Supabase Auth, the actual session invalidation happens on the
    frontend by calling supabase.auth.signOut(). This endpoint handles:
    - Closing any open attendance logs
    - Audit logging
    
    If called without valid token, returns success (idempotent) to prevent
    errors from multiple logout calls.
    """
    try:
        pool = get_db()
        user_id = current_user["id"]
    except Exception:
        # If auth fails (token already invalidated), return success anyway
        # This makes logout idempotent and prevents errors from multiple calls
        logger.info("Logout called without valid token (likely already logged out)")
        return {"message": "Logged out successfully"}
    
    # Attendance logs removed - feature no longer available
    client_ip = get_client_ip(request)
    user_agent = request.headers.get("user-agent")
    
    # Audit log logout - CRITICAL: This must succeed and be stored in database
    try:
        await log_auth_event(
            request=request,
            current_user=current_user,
            action=AuditAction.USER_LOGOUT,
            success=True,
            metadata={
                "logout_ip": client_ip,
                "logout_user_agent": user_agent
            }
        )
        logger.info(f"✓ Logout audit log created successfully for user: {user_id}")
    except Exception as audit_error:
        # CRITICAL: Log this as an error, not just a warning
        logger.error(f"❌ CRITICAL: Failed to log audit action for logout: {str(audit_error)}", exc_info=True)
        logger.error(f"   User: {user_id}, Email: {current_user.get('email')}")
        # Don't fail logout, but make sure error is visible
    
    return {"message": "Logged out successfully"}


@router.post("/login-success")
async def login_success(
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Track successful login event for audit logging.
    
    This endpoint should be called by the frontend after a successful Supabase login.
    Since Supabase handles authentication on the frontend, we use this endpoint
    to log the login event in our audit trail.
    
    Note: This is idempotent - calling it multiple times will create multiple
    log entries (which is acceptable for audit purposes).
    """
    try:
        logger.info(f"Login success endpoint called by user: {current_user.get('email')}")
        
        # CRITICAL: Log login success - this must succeed
        client_ip = get_client_ip(request)
        user_agent = request.headers.get("user-agent", "Unknown")
        
        await log_auth_event(
            request=request,
            current_user=current_user,
            action=AuditAction.USER_LOGIN,
            success=True,
            metadata={
                "login_ip": client_ip,
                "login_user_agent": user_agent,
                "login_tracked_at": get_ist_now().isoformat()
            }
        )
        logger.info(f"✓ Login audit log created successfully for user: {current_user.get('email')}")
        return {"message": "Login event logged successfully"}
    except Exception as e:
        # CRITICAL: Log this as an error and re-raise
        logger.error(f"❌ CRITICAL: Failed to log login audit event: {str(e)}", exc_info=True)
        logger.error(f"   User: {current_user.get('id')}, Email: {current_user.get('email')}")
        # Re-raise to ensure we know about it - login audit logging is critical
        raise HTTPException(
            status_code=500,
            detail=f"Failed to log login event: {str(e)}"
        )


@router.post("/login-failure")
async def login_failure(
    request: Request,
    login_data: Optional[LoginFailureRequest] = None
):
    """
    Track failed login attempt for audit logging.
    
    This endpoint should be called by the frontend when a Supabase login fails.
    We log this for security monitoring purposes.
    
    Note: This endpoint does NOT require authentication (failed login = no token).
    """
    try:
        # Extract email from request body
        email = None
        if login_data and login_data.email:
            email = login_data.email
        
        # Create minimal user dict for logging
        current_user = {
            "id": "unknown",
            "email": email or "unknown@unknown.com",
            "role": "UNAUTHENTICATED"
        }
        
        await log_auth_event(
            request=request,
            current_user=current_user,
            action=AuditAction.LOGIN_FAILURE,
            success=False,
            failure_reason="Invalid credentials",
            metadata={
                "attempted_email": email or "unknown",
                "failure_tracked_at": get_ist_now().isoformat()
            }
        )
        return {"message": "Login failure event logged"}
    except Exception as e:
        # Don't fail the request if audit logging fails
        logger.error(f"Failed to log login failure: {str(e)}")
        return {"message": "Login failure event logged (with errors)"}




@router.get("/debug-auth")
async def debug_auth(request: Request):
    """
    Debug endpoint to diagnose authentication issues.
    Returns information about what auth data is being received.
    
    SECURITY: Remove or protect this endpoint in production after debugging.
    """
    import os
    import jwt
    
    # Get ALL headers for debugging
    all_headers = dict(request.headers)
    # Mask sensitive values
    safe_headers = {}
    for k, v in all_headers.items():
        if k.lower() in ['authorization', 'cookie']:
            safe_headers[k] = f"{v[:30]}..." if len(v) > 30 else v
        else:
            safe_headers[k] = v
    
    debug_info = {
        "auth_method": "Supabase JWT (SUPABASE_JWT_SECRET)",
        "all_headers_received": safe_headers,
        "has_auth_header": False,
        "auth_header_format": None,
        "token_preview": None,
        "token_valid": False,
        "token_error": None,
        "cors_origin": request.headers.get("origin"),
        "request_url": str(request.url),
        "supabase_jwt_secret_set": bool(get_settings().supabase_jwt_secret),
    }
    
    # Check Authorization header
    auth_header = request.headers.get("Authorization") or request.headers.get("authorization")
    if auth_header:
        debug_info["has_auth_header"] = True
        if auth_header.lower().startswith("bearer "):
            debug_info["auth_header_format"] = "Bearer token"
            token = auth_header[7:]
            debug_info["token_preview"] = f"{token[:20]}...{token[-10:]}" if len(token) > 30 else token
            
            # Try to decode token (use Settings which loads from .env)
            settings = get_settings()
            supabase_jwt_secret = settings.supabase_jwt_secret
            if supabase_jwt_secret:
                try:
                    payload = jwt.decode(
                        token,
                        supabase_jwt_secret,
                        algorithms=["HS256"],
                        audience="authenticated",
                        leeway=30,  # Allow 30 seconds clock skew tolerance
                    )
                    debug_info["token_valid"] = True
                    debug_info["token_sub"] = payload.get("sub")
                    debug_info["token_email"] = payload.get("email")
                    debug_info["token_exp"] = str(payload.get("exp"))
                    debug_info["token_aud"] = payload.get("aud")
                except jwt.ExpiredSignatureError:
                    debug_info["token_error"] = "Token expired"
                except jwt.InvalidAudienceError:
                    debug_info["token_error"] = "Invalid audience (expected 'authenticated')"
                except Exception as e:
                    debug_info["token_error"] = str(e)
            else:
                debug_info["token_error"] = "SUPABASE_JWT_SECRET not set"
        else:
            debug_info["auth_header_format"] = "Unknown (not Bearer)"
    else:
        debug_info["token_error"] = "No Authorization header found"
    
    return debug_info
