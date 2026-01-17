"""
Hierarchy middleware for checking user access based on organizational hierarchy
"""
from typing import List
from fastapi import Request, HTTPException, status
from app.db_helper import DBHelper
from app.redis_client import get_redis, make_cache_key
from app.logger import logger
import json

CACHE_TTL = 300  # 5 minutes


async def get_subordinate_ids(user_id: str) -> List[str]:
    """Get all subordinate user IDs (direct and indirect) for a given user"""
    # Try to check cache first, but don't fail if Redis is unavailable
    try:
        redis = await get_redis()
        cache_key = make_cache_key("hierarchy", user_id)
        cached = await redis.get(cache_key)
        if cached:
            return json.loads(cached)
    except Exception as e:
        # If Redis fails (e.g., limit exceeded), continue without caching
        logger.warning(f"Redis cache unavailable for hierarchy lookup: {str(e)}")
    
    # Use recursive CTE for single query
    result = await DBHelper.query_raw(
        """
        WITH RECURSIVE subordinates AS (
            -- Base case: direct subordinates
            SELECT id FROM "users" WHERE "managerId" = $1
            UNION ALL
            -- Recursive case: subordinates of subordinates
            SELECT u.id FROM "users" u
            INNER JOIN subordinates s ON u."managerId" = s.id
        )
        SELECT id FROM subordinates
        """,
        user_id
    )
    
    subordinate_ids = [row["id"] for row in result]
    
    # Try to cache result, but don't fail if Redis is unavailable
    try:
        redis = await get_redis()
        cache_key = make_cache_key("hierarchy", user_id)
        await redis.setex(cache_key, CACHE_TTL, json.dumps(subordinate_ids))
    except Exception as e:
        # If Redis fails (e.g., limit exceeded), continue without caching
        logger.debug(f"Could not cache hierarchy result: {str(e)}")
    
    return subordinate_ids


async def get_visible_user_ids(user_id: str) -> List[str]:
    """Get visible user IDs for a given user (self + subordinates)"""
    subordinate_ids = await get_subordinate_ids(user_id)
    return [user_id] + subordinate_ids


async def check_ticket_access(request: Request, ticket_id: str, user_id: str) -> bool:
    """Check if user can access a ticket based on hierarchy rules"""
    ticket = await DBHelper.find_unique(
        model="tickets",
        where={"id": ticket_id},
        select={
            "taskOwner": True,
            "createdById": True,
            "currentAssigneeId": True,
        }
    )
    
    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Ticket not found"
        )
    
    subordinate_ids = await get_subordinate_ids(user_id)
    
    # User can access if:
    # 1. They own the ticket (taskOwner or createdBy)
    # 2. The ticket belongs to one of their subordinates
    assignee_id = ticket.get("currentAssigneeId")
    can_access = (
        ticket.get("taskOwner") == user_id or
        ticket.get("createdById") == user_id or
        ticket.get("currentAssigneeId") == user_id or
        ticket.get("taskOwner") in subordinate_ids or
        ticket.get("createdById") in subordinate_ids or
        (assignee_id in subordinate_ids if assignee_id else False)
    )
    
    if not can_access:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You cannot view tickets of your manager or peers"
        )
    
    return True

