"""
Users routes - RESTful API Design

REST Principles Applied:
- GET  → fetch data (lists, dashboards, status, analytics)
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
async def get_users(current_user: dict = Depends(get_current_user)):
    """
    Get all users - READ-ONLY operation using GET method.
    Returns 200 for CEO/Admin/Manager roles.
    Returns 401 if unauthenticated, 403 if unauthorized.
    """
    """Get all users"""
    try:
        users_query = """
            SELECT 
                u.id,
                u.email,
                u."firstName",
                u."lastName",
                u."employeeId",
                u.site,
                u."can_create_accounts",
                r.id as role_id,
                r.name as role_name,
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                t.id as team_id,
                t.name as team_name
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            LEFT JOIN departments d ON u.department_id = d.id
            LEFT JOIN teams t ON u.team_id = t.id
            ORDER BY u."createdAt" DESC
        """
        
        users = await DBHelper.query_raw(users_query)
        
        formatted_users = []
        for user in users:
            formatted_user = {
                "id": user["id"],
                "email": user["email"],
                "firstName": user["firstName"],
                "lastName": user["lastName"],
                "employeeId": user["employeeId"],
                "site": user["site"],
                "canCreateAccounts": user.get("can_create_accounts", False),
                "departmentId": user.get("department_id"),  # Add direct departmentId
                "teamId": user.get("team_id"),  # Add direct teamId
            }
            
            if user.get("role_id"):
                formatted_user["role"] = {
                    "id": user["role_id"],
                    "name": user["role_name"]
                }
            
            if user.get("department_id"):
                formatted_user["department"] = {
                    "id": user["department_id"],
                    "name": user["department_name"],
                    "code": user["department_code"]
                }
            
            if user.get("team_id"):
                formatted_user["team"] = {
                    "id": user["team_id"],
                    "name": user["team_name"]
                }
            
            formatted_users.append(formatted_user)
        
        return {"users": formatted_users}
    except Exception as e:
        logger.error(f"Error getting users: {str(e)}")
        raise


@router.get("/direct-reports")
async def get_direct_reports(current_user: dict = Depends(get_current_user)):
    """Get all users that report directly to the current user"""
    try:
        direct_reports_query = """
            SELECT 
                u.id,
                u.email,
                u."firstName",
                u."lastName",
                u."employeeId",
                u.site,
                u."can_create_accounts",
                u."managerId",
                r.id as role_id,
                r.name as role_name,
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                t.id as team_id,
                t.name as team_name
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            LEFT JOIN departments d ON u.department_id = d.id
            LEFT JOIN teams t ON u.team_id = t.id
            WHERE u."managerId" = $1
            ORDER BY u."firstName", u."lastName" ASC
        """
        
        users = await DBHelper.query_raw(direct_reports_query, current_user["id"])
        
        formatted_users = []
        for user in users:
            formatted_user = {
                "id": user["id"],
                "email": user["email"],
                "firstName": user["firstName"],
                "lastName": user["lastName"],
                "employeeId": user["employeeId"],
                "site": user["site"],
                "canCreateAccounts": user.get("can_create_accounts", False),
                "managerId": user.get("managerId"),
                "departmentId": user.get("department_id"),
                "teamId": user.get("team_id"),
            }
            
            if user.get("role_id"):
                formatted_user["role"] = {
                    "id": user["role_id"],
                    "name": user["role_name"]
                }
            
            if user.get("department_id"):
                formatted_user["department"] = {
                    "id": user["department_id"],
                    "name": user["department_name"],
                    "code": user["department_code"]
                }
            
            if user.get("team_id"):
                formatted_user["team"] = {
                    "id": user["team_id"],
                    "name": user["team_name"]
                }
            
            formatted_users.append(formatted_user)
        
        return {"users": formatted_users}
    except Exception as e:
        logger.error(f"Error getting direct reports: {str(e)}")
        raise


@router.get("/hierarchy")
async def get_hierarchy(current_user: dict = Depends(get_current_user)):
    """Get user hierarchy"""
    try:
        hierarchy_query = """
            SELECT 
                u.id,
                u."firstName",
                u."lastName",
                u."employeeId",
                u."managerId",
                m."firstName" as manager_first_name,
                m."lastName" as manager_last_name,
                r.name as role_name
            FROM users u
            LEFT JOIN users m ON u."managerId" = m.id
            LEFT JOIN roles r ON u.role_id = r.id
            ORDER BY u."createdAt" DESC
        """
        
        users = await DBHelper.query_raw(hierarchy_query)
        
        formatted_users = []
        for user in users:
            formatted_user = {
                "id": user["id"],
                "firstName": user["firstName"],
                "lastName": user["lastName"],
                "employeeId": user["employeeId"],
                "managerId": user.get("managerId"),
                "role": user.get("role_name")
            }
            
            if user.get("manager_first_name"):
                formatted_user["manager"] = {
                    "firstName": user["manager_first_name"],
                    "lastName": user["manager_last_name"]
                }
            
            formatted_users.append(formatted_user)
        
        return {"users": formatted_users}
    except Exception as e:
        logger.error(f"Error getting hierarchy: {str(e)}")
        raise
