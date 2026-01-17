"""
Authentication middleware for Supabase Auth
Validates Supabase access tokens using SUPABASE_JWT_SECRET.

⚠️ IMPORTANT: Custom authentication has been COMPLETELY REMOVED.

Why custom auth was removed:
- SECURITY: Manual JWT creation/secrets are error-prone and less secure
- SECURITY: Supabase JWT validation is cryptographically verified
- SECURITY: No password storage/hashing in backend - handled by Supabase Auth
- RELIABILITY: Supabase handles token expiration, refresh, and revocation

This is the ONLY authentication method supported:
- Token MUST be provided in the Authorization: Bearer <token> header
- NO cookies are used
- NO custom JWT generation - Supabase is the single source of truth
- NO password comparison - Supabase Auth handles all password operations
- Fetches user metadata from public.users table using auth.uid from token
"""
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt
import os
from typing import Dict, Optional
from app.config import get_settings
from app.logger import logger

# Optional database imports - gracefully degrade if not available
try:
    from app.db_helper import DBHelper
    HAS_DATABASE = True
except ImportError:
    HAS_DATABASE = False
    DBHelper = None

# Security scheme - requires Authorization header
security = HTTPBearer(auto_error=False)


def get_client_ip(request) -> str:
    """Extract client IP address from request, handling proxies and mock objects."""
    try:
        # Cloud Run and most proxies use X-Forwarded-For
        forwarded_for = request.headers.get("x-forwarded-for")
        if forwarded_for:
            # X-Forwarded-For can contain multiple IPs: client, proxy1, proxy2
            # The first one is the original client IP
            return forwarded_for.split(",")[0].strip()
        
        # Fallback to direct client IP
        if hasattr(request, 'client') and request.client:
            return request.client.host
    except (AttributeError, TypeError):
        # Handle mock request objects (e.g., from background tasks)
        pass
    
    return "127.0.0.1"  # Default to localhost for system-generated actions


async def get_current_user(request: Request) -> Dict:
    """
    Validate Supabase access token and return user data with database metadata.
    
    This function:
    - Reads token from Authorization: Bearer <token> header ONLY
    - Validates using SUPABASE_JWT_SECRET
    - Fetches user metadata from public.users table using auth.uid
    - Returns combined token data and database user info
    
    NO cookies, NO custom JWTs, NO Supabase API calls for verification.
    
    IMPORTANT: This should NEVER be called for OPTIONS requests (CORS preflight).
    FastAPI's CORSMiddleware handles OPTIONS before routes, but we add a guard anyway.
    
    Args:
        request: FastAPI Request object
        
    Returns:
        Dictionary containing user data from token and database
        
    Raises:
        HTTPException: If token is missing, invalid, or expired
    """
    # NEVER authenticate OPTIONS requests (CORS preflight)
    if request.method == "OPTIONS":
        return {"id": "preflight", "email": None, "role": None}
    
    # Extract token from Authorization header
    auth_header = request.headers.get("Authorization")
    
    if not auth_header or not auth_header.startswith("Bearer "):
        logger.warning("No valid Authorization header provided")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    token = auth_header.split(" ")[1]
    
    if not token:
        logger.warning("Empty token in Authorization header")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    # Get SUPABASE_JWT_SECRET from Settings (loads from .env file)
    from app.config import get_settings
    settings = get_settings()
    supabase_jwt_secret = settings.supabase_jwt_secret
    
    if not supabase_jwt_secret:
        logger.error("SUPABASE_JWT_SECRET environment variable is not set")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Server configuration error",
        )
    
    try:
        # Decode and validate the Supabase JWT token
        # Add 30 seconds leeway to handle clock skew between client/server
        payload = jwt.decode(
            token,
            supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
            leeway=30,  # Allow 30 seconds clock skew tolerance
        )
        
        # Extract user ID from the 'sub' claim (standard JWT subject)
        user_id = payload.get("sub")
        
        if not user_id:
            logger.warning("Token missing 'sub' claim")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token",
                headers={"WWW-Authenticate": "Bearer"},
            )
        
        # Build base user data from Supabase token claims
        user_metadata = payload.get("user_metadata", {})
        app_metadata = payload.get("app_metadata", {})
        
        result = {
            "id": user_id,
            "email": payload.get("email"),
            "role": payload.get("role", app_metadata.get("role", "user")),
            "aud": payload.get("aud"),
            "exp": payload.get("exp"),
            "iat": payload.get("iat"),
            "user_metadata": user_metadata,
            "app_metadata": app_metadata,
        }
        
        # Fetch user metadata from public.users table using auth.uid
        # CRITICAL: Database connection is REQUIRED for authentication
        if not HAS_DATABASE or not DBHelper:
            logger.error("Database helper not available - authentication cannot proceed")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database service unavailable. Please contact administrator.",
            )
        
        # Check if database pool is available
        from app.db import get_db
        db_pool = get_db()
        if db_pool is None:
            logger.error("Database connection pool not initialized - authentication cannot proceed")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database connection unavailable. Please ensure the database is running and accessible.",
            )
        
        try:
            # Join with roles table to get role information
            user_query = """
                SELECT 
                    u.*,
                    r.id as role_table_id,
                    r.name as role_table_name
                FROM "users" u
                LEFT JOIN "roles" r ON u."role_id" = r."id"
                WHERE u."id" = $1
            """
            users = await DBHelper.query_raw(user_query, user_id)
            
            if users and len(users) > 0:
                user_data = users[0]
                # Get role information - prefer database role over token role
                role_id = user_data.get("role_table_id")
                role_name = user_data.get("role_table_name")
                
                # Set role as object with id and name if available, otherwise use token role as string
                if role_id and role_name:
                    role_obj = {
                        "id": role_id,
                        "name": role_name
                    }
                else:
                    # Fallback to token role as string
                    role_obj = result.get("role", "user")
                
                # Merge database user data into result
                # Note: Database column is can_create_accounts (snake_case)
                can_create_accounts = user_data.get("can_create_accounts", False)
                result.update({
                    "firstName": user_data.get("firstName"),
                    "lastName": user_data.get("lastName"),
                    "employeeId": user_data.get("employeeId"),
                    "site": user_data.get("site"),
                    "managerId": user_data.get("managerId"),
                    "departmentId": user_data.get("department_id"),
                    "teamId": user_data.get("team_id"),
                    "roleId": user_data.get("role_id"),
                    "role": role_obj,  # Override token role with database role object
                    "canCreateAccounts": can_create_accounts,  # camelCase for frontend compatibility
                    "can_create_accounts": can_create_accounts,  # snake_case for backend compatibility
                    "passwordChangedAt": user_data.get("passwordChangedAt").isoformat() if user_data.get("passwordChangedAt") else None,
                })
                # Reduced logging frequency - only log on errors
                # logger.debug(f"Fetched user metadata from database for user: {user_id}")
                
                # ENTERPRISE SECURITY: Check password expiration (120-day rule)
                # Skip password expiration check for password change endpoints
                if not request.url.path.endswith("/change-password") and not request.url.path.endswith("/password-expiry/check"):
                    password_changed_at = user_data.get("passwordChangedAt")
                    if password_changed_at:
                        from datetime import datetime, timedelta
                        from app.config import get_settings
                        from app.utils.timezone import get_ist_now, to_ist
                        settings = get_settings()
                        
                        # Convert password_changed_at to timezone-aware datetime in IST
                        if isinstance(password_changed_at, str):
                            # Parse string to datetime
                            try:
                                password_changed_at = datetime.fromisoformat(password_changed_at.replace('Z', '+00:00'))
                            except ValueError:
                                # Try parsing without timezone
                                password_changed_at = datetime.fromisoformat(password_changed_at)
                        
                        # Ensure password_changed_at is timezone-aware in IST
                        password_changed_at_ist = to_ist(password_changed_at)
                        
                        # Calculate expiration date (timezone-aware)
                        expiration_date = password_changed_at_ist + timedelta(days=settings.password_expiration_days)
                        
                        # Get current time in IST (timezone-aware)
                        now = get_ist_now()
                        
                        # Check if expired (both are timezone-aware, comparison is safe)
                        if now > expiration_date:
                            days_expired = (now - expiration_date).days
                            logger.warning(f"Password expired for user {user_id} ({days_expired} days ago)")
                            raise HTTPException(
                                status_code=status.HTTP_403_FORBIDDEN,
                                detail=f"Password expired {days_expired} days ago. Please change your password.",
                                headers={"X-Requires-Password-Change": "true"}
                            )
                        
                        # Proactive warning: Send notification if password is expiring soon
                        # Only check once per day to avoid spam
                        days_until_expiry = (expiration_date - now).days
                        warning_days = [7, 3, 1]  # Send warnings at these thresholds
                        
                        if days_until_expiry in warning_days and days_until_expiry > 0:
                            # Check if we've already sent a warning today (avoid duplicate notifications)
                            try:
                                from app.routes.password_expiry import check_and_send_warning
                                # Run in background to avoid blocking the request
                                import asyncio
                                asyncio.create_task(check_and_send_warning(user_id, days_until_expiry))
                            except Exception as e:
                                # Don't fail the request if warning fails
                                logger.debug(f"Could not send password expiry warning: {str(e)}")
            else:
                # User not found in database - this is a critical error
                logger.error(f"User {user_id} not found in database - authentication failed")
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="User not found in database. Please contact administrator.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
        except HTTPException:
            # Re-raise HTTP exceptions (like password expiration, user not found)
            raise
        except RuntimeError as db_error:
            # Database connection error - fail authentication
            logger.error(f"Database connection error during authentication: {str(db_error)}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database connection unavailable. Please ensure the database is running and accessible.",
            )
        except Exception as db_error:
            # Other database errors - fail authentication
            logger.error(f"Database error during authentication: {str(db_error)}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database service error. Please contact administrator.",
            )
        
        # Reduced logging frequency - only log on errors
        # logger.debug(f"Authenticated user: {user_id}")
        return result
        
    except jwt.ExpiredSignatureError:
        logger.warning("Token expired")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token expired",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.InvalidAudienceError:
        logger.warning("Token has invalid audience")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.DecodeError as e:
        # Log detailed error for Cloud Run debugging
        logger.warning(f"JWT decode error: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except Exception as e:
        # Log error for Cloud Run debugging
        logger.error(f"JWT validation error: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )


async def get_current_user_async(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)
) -> Dict:
    """
    Async wrapper for get_current_user for use with FastAPI Depends.
    Maintains backward compatibility with existing route signatures.
    """
    return await get_current_user(request)


async def get_optional_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)
) -> Optional[Dict]:
    """
    Optional authentication - returns user if token is valid, None otherwise.
    Does not raise exceptions for missing/invalid tokens.
    """
    try:
        return await get_current_user(request)
    except HTTPException:
        return None

