"""
CEO-Only Access Control Middleware

This middleware enforces that only users with the CEO role can access protected endpoints.
This is a server-side enforcement - frontend role checks are NOT sufficient.

Usage:
    from app.middleware.requireCEO import require_ceo
    
    @router.get("/api/audit-logs")
    @require_ceo
    async def get_audit_logs(...):
        ...
"""

from fastapi import Depends, HTTPException, status, Request
from typing import Dict
from app.middleware.auth import get_current_user
from app.utils.policy import is_ceo
from app.logger import logger
from app.services.auditLogger import log_access_denied


async def require_ceo(
    request: Request,
    current_user: Dict = Depends(get_current_user)
) -> Dict:
    """
    Dependency that ensures only CEO users can access the endpoint.
    
    This is server-side enforcement - frontend role checks are NOT sufficient.
    
    Args:
        request: FastAPI Request object
        current_user: User dict from get_current_user
        
    Returns:
        User dict (unchanged) if user is CEO
        
    Raises:
        HTTPException: 403 Forbidden if user is not CEO
    """
    # Check if user is CEO
    user_is_ceo = await is_ceo(current_user)
    
    if not user_is_ceo:
        user_id = current_user.get("id", "unknown")
        user_email = current_user.get("email", "unknown")
        role_name = current_user.get("role", {}).get("name") if isinstance(current_user.get("role"), dict) else current_user.get("role", "UNKNOWN")
        
        logger.warning(f"Access denied: Non-CEO user {user_email} ({role_name}) attempted to access CEO-only endpoint: {request.url.path}")
        
        # Log the access denial attempt
        try:
            await log_access_denied(
                request=request,
                current_user=current_user,
                resource=request.url.path,
                reason=f"User role '{role_name}' is not CEO"
            )
        except Exception as e:
            # Don't fail the request if audit logging fails
            logger.error(f"Failed to log access denial: {str(e)}")
        
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: CEO role required"
        )
    
    return current_user
