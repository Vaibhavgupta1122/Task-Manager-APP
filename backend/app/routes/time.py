"""
Time API - Provides IST (Indian Standard Time) to clients
This endpoint ensures all clients get the correct IST time regardless of their system clock
"""
from fastapi import APIRouter
from datetime import datetime
from app.utils.timezone import get_ist_now, IST
from app.logger import logger

router = APIRouter()


@router.get("/ist")
async def get_ist_time():
    """
    Get current IST (Indian Standard Time).
    
    This endpoint provides the authoritative time source for the application.
    Clients should use this instead of relying on system time to prevent manipulation.
    
    Returns:
    {
        "timestamp": "2024-12-30T10:37:08+05:30",
        "datetime": "2024-12-30 10:37:08",
        "date": "2024-12-30",
        "time": "10:37:08",
        "timezone": "Asia/Kolkata",
        "unix_timestamp": 1735538828
    }
    """
    try:
        ist_now = get_ist_now()
        
        return {
            "timestamp": ist_now.isoformat(),
            "datetime": ist_now.strftime("%Y-%m-%d %H:%M:%S"),
            "date": ist_now.strftime("%Y-%m-%d"),
            "time": ist_now.strftime("%H:%M:%S"),
            "timezone": "Asia/Kolkata",
            "unix_timestamp": int(ist_now.timestamp()),
            "year": ist_now.year,
            "month": ist_now.month,
            "day": ist_now.day,
            "hour": ist_now.hour,
            "minute": ist_now.minute,
            "second": ist_now.second,
        }
    except Exception as e:
        logger.error(f"Error getting IST time: {str(e)}")
        raise

