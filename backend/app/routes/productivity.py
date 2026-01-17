"""
Productivity Management Routes
Tracks daily productivity based on login/logout events
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request
from datetime import date
from typing import Optional
from app.middleware.auth import get_current_user, get_client_ip
from app.services.productivity_service import ProductivityService
from app.logger import logger

router = APIRouter()


@router.get("/daily")
async def get_daily_productivity(
    target_date: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    """
    Get daily productivity data for current user.
    If target_date is not provided, returns today's data.
    
    Returns:
    - date: Date of the productivity record
    - firstLoginTime: First login time of the day
    - lastLogoutTime: Last logout time of the day
    - totalWorkSeconds: Total work time in seconds
    - totalBreakSeconds: Total break time in seconds
    - breakCount: Number of breaks taken
    - totalWorkHours: Total work time in hours (calculated)
    - totalBreakHours: Total break time in hours (calculated)
    - currentState: Current state ('WORKING', 'ON_BREAK', or 'IDLE')
    """
    try:
        user_id = current_user["id"]
        
        # Parse target_date if provided
        parsed_date = None
        if target_date:
            try:
                parsed_date = date.fromisoformat(target_date)
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid date format. Use YYYY-MM-DD"
                )
        
        productivity_data = await ProductivityService.get_daily_productivity(
            user_id=user_id,
            target_date=parsed_date
        )
        
        return {
            "success": True,
            "data": productivity_data
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting daily productivity: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get productivity data"
        )


@router.get("/session/status")
async def get_session_status(current_user: dict = Depends(get_current_user)):
    """
    Get current session status (WORKING, ON_BREAK, or IDLE).
    Also ensures work session is started if user is logged in but has no active session.
    """
    try:
        user_id = current_user["id"]
        current_state = await ProductivityService._get_current_state(user_id)
        
        # If state is IDLE but user is authenticated, try to start a work session
        if current_state == "IDLE":
            try:
                # Try to start work session (non-blocking)
                await ProductivityService.start_work_session(
                    user_id=user_id,
                    ip_address=None,
                    user_agent=None
                )
                # Re-check state after starting session
                current_state = await ProductivityService._get_current_state(user_id)
                logger.info(f"Started work session for user {user_id} via status check")
            except Exception as start_err:
                logger.warning(f"Failed to start work session via status check: {str(start_err)}")
        
        return {
            "success": True,
            "state": current_state
        }
    except Exception as e:
        logger.error(f"Error getting session status: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get session status"
        )


@router.post("/session/ensure-active")
async def ensure_work_session_active(
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """
    Ensure work session is active for the current user.
    This endpoint can be called to guarantee work session starts, bypassing any caching.
    """
    try:
        user_id = current_user["id"]
        client_ip = get_client_ip(request)
        user_agent = request.headers.get("user-agent")
        
        session_result = await ProductivityService.start_work_session(
            user_id=user_id,
            ip_address=client_ip,
            user_agent=user_agent
        )
        
        return {
            "success": True,
            "sessionActive": True,
            "sessionId": session_result.get("sessionId"),
            "sessionStart": session_result.get("sessionStart"),
            "alreadyActive": session_result.get("alreadyActive", False)
        }
    except Exception as e:
        logger.error(f"Error ensuring work session: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to ensure work session"
        )

