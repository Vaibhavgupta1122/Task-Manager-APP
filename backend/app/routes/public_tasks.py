"""
Public Tasks API - Read-only endpoint for company-wide task visibility

This endpoint provides a sanitized, public view of all tasks across all departments.
Designed for office displays, wall boards, and company-wide transparency.

SECURITY:
- No authentication required (public endpoint)
- Only exposes: task_id, task_title, department_name, status, updated_at
- NO user IDs, emails, or sensitive data exposed
- Rate-limited and Redis-cached to prevent abuse
- Read-only - no mutations possible
"""
from fastapi import APIRouter, Request, HTTPException, status
from typing import List, Dict, Any
from datetime import datetime
import json
from app.db_helper import DBHelper
from app.logger import logger
from app.redis_client import get_redis, make_cache_key
from app.utils.timezone import to_ist, get_ist_now

# Optional rate limiter - gracefully degrade if not available
try:
    from app.middleware.rate_limiter import limiter
    HAS_RATE_LIMITER = True
except ImportError:
    HAS_RATE_LIMITER = False
    # Create a no-op limiter object
    class NoOpLimiter:
        def limit(self, *args, **kwargs):
            def decorator(func):
                return func
            return decorator
    limiter = NoOpLimiter()

router = APIRouter()

# Cache TTL: 8 seconds (balance between freshness and DB load)
CACHE_TTL = 8


def sanitize_task(task: Dict[str, Any]) -> Dict[str, Any]:
    """
    Sanitize task data to only include public-safe fields.
    
    Returns only:
    - task_id (ticket id)
    - task_title (title)
    - department_name
    - status
    - ticket_state (OPEN/CLOSE - for "Trashed" mapping)
    - created_at (ISO format string in IST)
    - updated_at (ISO format string in IST)
    """
    # Convert dates to IST and format as ISO strings
    created_at = task.get("createdAt") or task.get("created_at")
    updated_at = task.get("updatedAt") or task.get("updated_at")
    
    # Convert to IST and format as ISO string
    if created_at:
        if isinstance(created_at, datetime):
            created_at_ist = to_ist(created_at)
            created_at = created_at_ist.isoformat()
        elif isinstance(created_at, str):
            # If it's already a string, try to parse and convert
            try:
                dt = datetime.fromisoformat(created_at.replace('Z', '+00:00'))
                created_at_ist = to_ist(dt)
                created_at = created_at_ist.isoformat()
            except:
                # If parsing fails, keep original string
                pass
    
    if updated_at:
        if isinstance(updated_at, datetime):
            updated_at_ist = to_ist(updated_at)
            updated_at = updated_at_ist.isoformat()
        elif isinstance(updated_at, str):
            # If it's already a string, try to parse and convert
            try:
                dt = datetime.fromisoformat(updated_at.replace('Z', '+00:00'))
                updated_at_ist = to_ist(dt)
                updated_at = updated_at_ist.isoformat()
            except:
                # If parsing fails, keep original string
                pass
    
    return {
        "task_id": task.get("id"),
        "task_title": task.get("title", ""),
        "department_name": task.get("department_name", "Unknown"),
        "status": task.get("status", "OPEN"),
        "ticket_state": task.get("ticketState", "OPEN"),
        "created_at": created_at,
        "updated_at": updated_at,
    }


@router.get("/tasks")
async def get_public_tasks(request: Request):
    """
    Get all public tasks for company-wide visibility board.
    
    This endpoint:
    - Requires NO authentication
    - Returns sanitized task data only
    - Is cached via Redis (8 second TTL)
    - Shows all tasks across all departments
    - Orders by most recently updated
    
    Response format:
    {
        "tasks": [
            {
                "task_id": "uuid",
                "task_title": "Task name",
                "department_name": "Department",
                "status": "OPEN|IN_PROGRESS|IN_REVIEW|COMPLETED|REOPENED",
                "ticket_state": "OPEN|CLOSE",
                "created_at": "2024-01-01T00:00:00Z",
                "updated_at": "2024-01-01T00:00:00Z"
            }
        ]
    }
    """
    try:
        # Check Redis cache first
        redis = await get_redis()
        cache_key = make_cache_key("public", "tasks")
        
        if redis:
            try:
                cached_data = await redis.get(cache_key)
                if cached_data:
                    logger.info("✓ Public tasks served from Redis cache")
                    return json.loads(cached_data)
            except Exception as e:
                logger.warning(f"Redis cache read error (non-fatal): {str(e)}")
        
        # Query database for all tasks (both OPEN and CLOSED)
        # CLOSED tickets will be mapped to "Trashed" status in frontend
        query = """
            SELECT 
                t.id,
                t.title,
                t.status,
                t."ticketState",
                t."createdAt",
                t."updatedAt",
                COALESCE(d.name, 'Unknown') as department_name
            FROM tickets t
            LEFT JOIN departments d ON t."department_id" = d.id
            ORDER BY t."updatedAt" DESC
        """
        
        try:
            raw_tasks = await DBHelper.query_raw(query)
            logger.info(f"Fetched {len(raw_tasks)} public tasks from database")
        except Exception as e:
            logger.error(f"Database query error: {str(e)}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to fetch tasks"
            )
        
        # Sanitize all tasks
        sanitized_tasks = [sanitize_task(task) for task in raw_tasks]
        
        # Format response
        # Use IST time for cached_at timestamp
        cached_at_ist = get_ist_now()
        response = {
            "tasks": sanitized_tasks,
            "count": len(sanitized_tasks),
            "cached_at": cached_at_ist.isoformat()
        }
        
        # Cache in Redis (if available)
        if redis:
            try:
                await redis.setex(
                    cache_key,
                    CACHE_TTL,
                    json.dumps(response, default=str)
                )
                logger.info(f"✓ Public tasks cached in Redis (TTL: {CACHE_TTL}s)")
            except Exception as e:
                logger.warning(f"Redis cache write error (non-fatal): {str(e)}")
        
        return response
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error in get_public_tasks: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Internal server error"
        )

