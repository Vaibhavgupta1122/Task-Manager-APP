"""
Departments API routes - RESTful API Design

REST Principles Applied:
- GET  → fetch data (lists, dashboards, status, analytics) - READ-ONLY
- POST → create new records
- PUT / PATCH → update records
- DELETE → delete records

This file contains READ-ONLY operations using GET methods.
All endpoints return data without modifying state.
"""
from fastapi import APIRouter, Depends
from app.middleware.auth import get_current_user
from app.db_helper import DBHelper
from app.logger import logger

router = APIRouter()


@router.get("")
async def get_all_departments(current_user: dict = Depends(get_current_user)):
    """
    Get all departments - READ-ONLY operation using GET method.
    Returns 200 for authenticated users.
    Returns 401 if unauthenticated, 403 if unauthorized.
    """
    try:
        query = 'SELECT * FROM "departments" ORDER BY "name"'
        departments = await DBHelper.query_raw(query)
        return {"departments": departments}
    except Exception as e:
        logger.error(f"Error fetching departments: {str(e)}")
        # Return empty list if database query fails
        return {"departments": []}

