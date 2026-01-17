"""
Notifications API routes
"""
from fastapi import APIRouter, Depends, Query
from typing import Optional
from app.middleware.auth import get_current_user
from app.db_helper import DBHelper
from app.logger import logger

router = APIRouter()


@router.get("")
async def get_notifications(
    unreadOnly: Optional[bool] = Query(False),
    limit: Optional[int] = Query(None),
    current_user: dict = Depends(get_current_user)
):
    """Get user notifications"""
    try:
        user_id = current_user.get("id")
        
        # Build query
        if unreadOnly:
            query = '''
                SELECT * FROM "notifications" 
                WHERE "userId" = $1 AND "isRead" = false 
                ORDER BY "createdAt" DESC
            '''
        else:
            query = '''
                SELECT * FROM "notifications" 
                WHERE "userId" = $1 
                ORDER BY "createdAt" DESC
            '''
        
        if limit:
            query += f" LIMIT {limit}"
        
        notifications = await DBHelper.query_raw(query, user_id)
        
        # Count unread
        count_query = '''
            SELECT COUNT(*) as count FROM "notifications" 
            WHERE "userId" = $1 AND "isRead" = false
        '''
        count_result = await DBHelper.query_raw(count_query, user_id)
        unread_count = count_result[0]["count"] if count_result else 0
        
        return {
            "notifications": notifications,
            "unreadCount": unread_count
        }
    except Exception as e:
        logger.error(f"Error fetching notifications: {str(e)}")
        return {"notifications": [], "unreadCount": 0}


@router.patch("/{notificationId}/read")
async def mark_notification_read(
    notificationId: str,
    current_user: dict = Depends(get_current_user)
):
    """Mark notification as read"""
    try:
        query = '''
            UPDATE "notifications" 
            SET "isRead" = true, "readAt" = NOW() 
            WHERE "id" = $1 AND "userId" = $2
        '''
        await DBHelper.execute_raw(query, notificationId, current_user["id"])
        return {"message": "Notification marked as read"}
    except Exception as e:
        logger.error(f"Error marking notification read: {str(e)}")
        return {"message": "Failed to update notification"}


@router.patch("/read-all")
async def mark_all_notifications_read(current_user: dict = Depends(get_current_user)):
    """Mark all notifications as read"""
    try:
        query = '''
            UPDATE "notifications" 
            SET "isRead" = true, "readAt" = NOW() 
            WHERE "userId" = $1 AND "isRead" = false
        '''
        await DBHelper.execute_raw(query, current_user["id"])
        return {"message": "All notifications marked as read"}
    except Exception as e:
        logger.error(f"Error marking all notifications read: {str(e)}")
        return {"message": "Failed to update notifications"}

