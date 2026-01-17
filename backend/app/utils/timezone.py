"""
Timezone utilities for IST (Indian Standard Time)
All server-side timestamps should use IST to prevent time manipulation
"""
from datetime import datetime, timezone, timedelta
from typing import Optional

# IST timezone constant (UTC+5:30)
# Initialize IST timezone with proper error handling
# Use fixed offset as default (works on all platforms, no DST for IST)
IST_OFFSET = timedelta(hours=5, minutes=30)
IST = timezone(IST_OFFSET, name="Asia/Kolkata")

# Try to upgrade to ZoneInfo if available (better DST handling, but not required)
try:
    from zoneinfo import ZoneInfo
    try:
        # Try to use ZoneInfo for better timezone handling
        IST = ZoneInfo("Asia/Kolkata")
    except Exception:
        # If ZoneInfo fails (e.g., tzdata not installed), keep using fixed offset
        # This is fine for IST since it doesn't have DST
        pass
except ImportError:
    # zoneinfo not available (Python < 3.9), keep using fixed offset
    pass


def get_ist_now() -> datetime:
    """
    Get current datetime in IST timezone.
    This is the authoritative time source - always use this instead of datetime.now()
    """
    return datetime.now(IST)


def get_ist_date() -> datetime:
    """
    Get current date in IST (time set to 00:00:00).
    Useful for date comparisons and attendance records.
    """
    now = get_ist_now()
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def to_ist(dt: Optional[datetime]) -> Optional[datetime]:
    """
    Convert a datetime to IST timezone.
    If datetime is naive (no timezone), assumes it's already in IST.
    If datetime has timezone, converts to IST.
    """
    if dt is None:
        return None
    
    if dt.tzinfo is None:
        # Naive datetime - assume it's IST
        return dt.replace(tzinfo=IST)
    
    # Convert to IST
    return dt.astimezone(IST)


def format_ist_datetime(dt: Optional[datetime], format_str: str = "%Y-%m-%d %H:%M:%S") -> str:
    """
    Format a datetime in IST timezone.
    """
    if dt is None:
        return "N/A"
    
    ist_dt = to_ist(dt)
    return ist_dt.strftime(format_str)


def get_ist_timestamp() -> str:
    """
    Get current IST timestamp as ISO format string.
    """
    return get_ist_now().isoformat()


def to_naive(dt: Optional[datetime]) -> Optional[datetime]:
    """
    Convert a timezone-aware datetime to naive datetime for database storage.
    Removes timezone info but keeps the time value (assumes database stores in IST).
    
    This is needed because PostgreSQL timestamp columns (without timezone) expect naive datetimes.
    """
    if dt is None:
        return None
    
    if dt.tzinfo is None:
        # Already naive, return as-is
        return dt
    
    # Remove timezone info but keep the time value
    # This assumes the database stores timestamps in IST
    return dt.replace(tzinfo=None)


def to_ist_iso(dt: Optional[datetime]) -> Optional[str]:
    """
    Convert a datetime to IST and return as ISO format string.
    This is the standard way to return timestamps from the API.
    
    Args:
        dt: datetime object (can be naive or timezone-aware, from database)
    
    Returns:
        ISO format string in IST, or None if dt is None
    """
    if dt is None:
        return None
    
    # Convert to IST
    ist_dt = to_ist(dt)
    
    # Return as ISO string
    return ist_dt.isoformat()


def parse_ist_datetime(dt_str: str) -> datetime:
    """
    Parse an ISO format datetime string and convert to IST timezone.
    
    Args:
        dt_str: ISO format datetime string (e.g., "2024-01-01T10:00:00" or "2024-01-01T10:00:00+05:30")
    
    Returns:
        datetime object in IST timezone
    """
    # Try parsing with timezone info first
    try:
        dt = datetime.fromisoformat(dt_str.replace('Z', '+00:00'))
        if dt.tzinfo is None:
            # Naive datetime - assume it's IST
            return dt.replace(tzinfo=IST)
        return dt.astimezone(IST)
    except ValueError:
        # Try parsing as naive datetime and assume IST
        try:
            dt = datetime.strptime(dt_str, "%Y-%m-%dT%H:%M:%S")
            return dt.replace(tzinfo=IST)
        except ValueError:
            # Try date only
            dt = datetime.strptime(dt_str, "%Y-%m-%d")
            return dt.replace(tzinfo=IST)
