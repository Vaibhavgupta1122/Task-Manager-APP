"""
Roles API routes
"""
from fastapi import APIRouter, Depends
from app.middleware.auth import get_current_user
from app.db_helper import DBHelper
from app.logger import logger

router = APIRouter()


@router.get("")
async def get_all_roles(current_user: dict = Depends(get_current_user)):
    """Get all roles"""
    try:
        query = 'SELECT * FROM "roles" ORDER BY "name"'
        roles = await DBHelper.query_raw(query)
        return {"roles": roles}
    except Exception as e:
        logger.error(f"Error fetching roles: {str(e)}")
        return {"roles": []}

