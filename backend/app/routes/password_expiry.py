"""
Password Expiry API routes and background tasks
"""
from fastapi import APIRouter, Depends, HTTPException, status
from app.middleware.auth import get_current_user
from app.logger import logger
from app.db_helper import DBHelper
from app.config import get_settings
from app.services.notification_service import notify_password_expiry_warning
from datetime import datetime, timedelta
from typing import Dict
import asyncio

router = APIRouter()
settings = get_settings()

# Password expiration period: 120 days
PASSWORD_EXPIRATION_DAYS = settings.password_expiration_days

# Warning thresholds (send notifications at these days before expiry)
WARNING_DAYS = [7, 3, 1]  # Send warnings 7 days, 3 days, and 1 day before expiry


async def check_password_expired(user_id: str) -> tuple[bool, int]:
    """
    Check if user's password has expired.
    
    Returns:
        (is_expired, days_until_expiry)
        - is_expired: True if password has expired
        - days_until_expiry: Negative if expired, positive if not expired
    """
    try:
        query = """
            SELECT "passwordChangedAt" 
            FROM users 
            WHERE id = $1
        """
        result = await DBHelper.query_raw(query, user_id)
        
        if not result or len(result) == 0:
            # User not found - treat as expired for security
            return (True, -1)
        
        password_changed_at = result[0].get("passwordChangedAt")
        if not password_changed_at:
            # No password change date - treat as expired
            return (True, -1)
        
        # Calculate expiration date
        from app.utils.timezone import get_ist_now, to_ist
        
        # Convert password_changed_at to datetime if it's a string
        if isinstance(password_changed_at, str):
            try:
                password_changed_at = datetime.fromisoformat(password_changed_at.replace('Z', '+00:00'))
            except ValueError:
                # Try parsing without timezone
                password_changed_at = datetime.fromisoformat(password_changed_at)
        elif not hasattr(password_changed_at, 'isoformat'):
            return (True, -1)
        
        # Always convert to timezone-aware IST datetime (handles both naive and aware)
        password_changed_at_ist = to_ist(password_changed_at)
        
        # Calculate expiration date (timezone-aware)
        expiration_date = password_changed_at_ist + timedelta(days=PASSWORD_EXPIRATION_DAYS)
        
        # Get current time in IST (timezone-aware)
        now = get_ist_now()
        
        # Both are timezone-aware, comparison is safe
        days_until_expiry = (expiration_date - now).days
        is_expired = days_until_expiry < 0
        
        return (is_expired, days_until_expiry)
    except Exception as e:
        logger.error(f"Error checking password expiration for user {user_id}: {str(e)}")
        # On error, don't block access but log it
        return (False, PASSWORD_EXPIRATION_DAYS)


@router.get("/check")
async def check_password_expiry(current_user: dict = Depends(get_current_user)):
    """Check if user's password is expiring soon (120-day rule)"""
    user_id = current_user.get("id")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not authenticated"
        )
    
    is_expired, days_until_expiry = await check_password_expired(user_id)
    
    # Send warning notification if password is expiring soon (only once per threshold)
    if not is_expired and days_until_expiry in WARNING_DAYS:
        # Check if we've already sent a notification for this threshold today
        await check_and_send_warning(user_id, days_until_expiry)
    
    return {
        "requiresChange": is_expired,
        "daysUntilExpiry": days_until_expiry,
        "expirationDays": PASSWORD_EXPIRATION_DAYS,
        "message": f"Password expired {abs(days_until_expiry)} days ago" if is_expired else f"Password expires in {days_until_expiry} days"
    }


async def check_and_send_warning(user_id: str, days_remaining: int):
    """
    Check if we've already sent a warning for this threshold today, and send if not.
    This prevents duplicate notifications.
    """
    try:
        # Check if notification was already sent today for this threshold
        from app.utils.timezone import get_ist_date
        today = get_ist_date().date()
        check_query = """
            SELECT id FROM notifications
            WHERE user_id = $1
            AND type = 'PASSWORD_EXPIRY_WARNING'
            AND message LIKE $2
            AND DATE("created_at") = $3
            LIMIT 1
        """
        message_pattern = f"%expire in {days_remaining} days%"
        existing = await DBHelper.query_raw(check_query, user_id, message_pattern, today)
        
        if not existing or len(existing) == 0:
            # Send warning notification
            await notify_password_expiry_warning(user_id, days_remaining)
            logger.info(f"Password expiry warning sent to user {user_id} ({days_remaining} days remaining)")
    except Exception as e:
        logger.error(f"Error sending password expiry warning to user {user_id}: {str(e)}")


async def check_all_users_password_expiry_task():
    """
    Background task to check all users for expiring passwords and send warnings.
    This should be called daily (e.g., via cron job or scheduled task).
    """
    try:
        logger.info("Starting password expiry check for all users...")
        
        # Get all users with passwords
        query = """
            SELECT id, "passwordChangedAt", email
            FROM users
            WHERE "passwordChangedAt" IS NOT NULL
        """
        users = await DBHelper.query_raw(query)
        
        if not users:
            logger.info("No users with password change dates found")
            return
        
        logger.info(f"Checking {len(users)} users for password expiry...")
        
        warned_count = 0
        for user in users:
            try:
                user_id = user.get("id")
                password_changed_at = user.get("passwordChangedAt")
                
                if not password_changed_at:
                    continue
                
                # Calculate days until expiry using IST
                from app.utils.timezone import get_ist_now, to_ist
                
                # Convert password_changed_at to datetime if it's a string
                if isinstance(password_changed_at, str):
                    try:
                        password_changed_at = datetime.fromisoformat(password_changed_at.replace('Z', '+00:00'))
                    except ValueError:
                        # Try parsing without timezone
                        password_changed_at = datetime.fromisoformat(password_changed_at)
                
                # Always convert to timezone-aware IST datetime (handles both naive and aware)
                password_changed_at_ist = to_ist(password_changed_at)
                
                # Calculate expiration date (timezone-aware)
                expiration_date = password_changed_at_ist + timedelta(days=PASSWORD_EXPIRATION_DAYS)
                
                # Get current time in IST (timezone-aware)
                now = get_ist_now()
                
                # Both are timezone-aware, comparison is safe
                days_until_expiry = (expiration_date - now).days
                
                # Send warning if password is expiring soon (at warning thresholds)
                if days_until_expiry in WARNING_DAYS and days_until_expiry > 0:
                    await check_and_send_warning(user_id, days_until_expiry)
                    warned_count += 1
                    
            except Exception as e:
                logger.error(f"Error checking password expiry for user {user.get('id')}: {str(e)}")
                continue
        
        logger.info(f"Password expiry check complete. Warnings sent to {warned_count} users.")
        
    except Exception as e:
        logger.error(f"Error in password expiry check task: {str(e)}", exc_info=True)


@router.post("/check-all")
async def trigger_password_expiry_check(current_user: dict = Depends(get_current_user)):
    """
    Manually trigger password expiry check for all users.
    Admin/CEO only - for testing and manual triggers.
    """
    # Check if user is admin or CEO
    user_role = current_user.get("role", {}).get("name", "").upper() if current_user.get("role") else ""
    if user_role not in ["CEO", "ADMIN", "SUPER_ADMIN"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only admins can trigger password expiry checks"
        )
    
    # Run check in background
    asyncio.create_task(check_all_users_password_expiry())
    
    return {
        "message": "Password expiry check started",
        "status": "running"
    }

