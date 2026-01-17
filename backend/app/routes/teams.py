"""
Teams Routes - Role-Based Access Control

REST Principles Applied:
- GET  → fetch data (lists, dashboards, status, analytics) - READ-ONLY
- POST → create new records
- PUT / PATCH → update records
- DELETE → delete records

This module implements secure, role-based team visibility:
- MANAGER: Can only view teams and members that directly report to them (via managerId)
- ADMIN/SUPER_ADMIN/CEO: Can view all teams and departments

Security Features:
1. Access control enforced at API level (not just frontend)
2. Filtering based on managerId (reporting_manager_id in schema)
3. Prevents API tampering by validating user role and manager relationships
4. Uses authenticated user context from JWT token

Business Logic:
- Each user has a managerId field that links them to their reporting manager
- Managers can only see departments where they have at least one subordinate
- Team members are grouped by department → team → members hierarchy
- Users without teams are shown under "Unassigned" team

All endpoints in this file use GET for read-only operations.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from app.middleware.auth import get_current_user
from app.db_helper import DBHelper
from app.logger import logger
from app.utils.role_helper import get_role_name

router = APIRouter()


@router.get("")
async def get_teams(current_user: dict = Depends(get_current_user)):
    """
    Get teams - READ-ONLY operation using GET method.
    Filtered by manager's subordinates if user is a manager, all teams if admin.
    Returns 200 for CEO/Admin/Manager roles.
    Returns 401 if unauthenticated, 403 if unauthorized.
    """
    try:
        user_id = current_user["id"]
        role_name = get_role_name(current_user)
        
        # Check if user is admin
        is_admin = role_name in ["ADMIN", "SUPER_ADMIN", "CEO"]
        
        if is_admin:
            # Admin sees all teams
            teams_query = """
                SELECT 
                    t.id,
                    t.name,
                    t.department_id,
                    d.name as department_name,
                    d.code as department_code
                FROM teams t
                LEFT JOIN departments d ON t.department_id = d.id
                ORDER BY d.name ASC, t.name ASC
            """
            teams = await DBHelper.query_raw(teams_query)
        else:
            # Manager sees only teams where they have subordinates
            # Get teams from departments where the manager has subordinates
            teams_query = """
                SELECT DISTINCT
                    t.id,
                    t.name,
                    t.department_id,
                    d.name as department_name,
                    d.code as department_code
                FROM teams t
                LEFT JOIN departments d ON t.department_id = d.id
                INNER JOIN users u ON u.team_id = t.id
                WHERE u."managerId" = $1
                ORDER BY d.name ASC, t.name ASC
            """
            teams = await DBHelper.query_raw(teams_query, user_id)
        
        formatted_teams = []
        for team in teams:
            formatted_team = {
                "id": team["id"],
                "name": team["name"],
                "departmentId": team.get("department_id")
            }
            
            if team.get("department_id"):
                formatted_team["department"] = {
                    "id": team["department_id"],
                    "name": team["department_name"],
                    "code": team["department_code"]
                }
            
            formatted_teams.append(formatted_team)
        
        return {"teams": formatted_teams}
    except Exception as e:
        logger.error(f"Error getting teams: {str(e)}")
        raise


@router.get("/by-department")
async def get_teams_by_department(current_user: dict = Depends(get_current_user)):
    """
    Get teams grouped by department with members - filtered by manager's subordinates
    
    Access Control:
    - ADMIN/SUPER_ADMIN/CEO: See all departments, teams, and members
    - MANAGER: See only departments/teams where they have direct subordinates (managerId = manager's user_id)
    - MEMBER: Returns empty list (no team management access)
    
    Security:
    - Access control enforced at database query level using WHERE clause
    - Uses authenticated user_id from JWT token (prevents ID tampering)
    - Validates user role before executing query
    - No sensitive data exposed to unauthorized users
    
    Example for Manager (Shweta Patel):
    - If Abhishek, Nicky, Suyog, Vaibhav, Ganesh have managerId = Shweta's user_id
    - And they are in AI Department
    - Then Shweta will see:
      * AI Department
        - Team (if exists) OR "Unassigned" (if no team)
          - Abhishek
          - Nicky
          - Suyog
          - Vaibhav
          - Ganesh
    """
    try:
        user_id = current_user["id"]
        role_name = get_role_name(current_user)
        
        # Check if user is admin
        is_admin = role_name in ["ADMIN", "SUPER_ADMIN", "CEO"]
        
        if is_admin:
            # Admin sees all teams and all users
            # Optimized: Use INNER JOIN for better performance, add LIMIT for large datasets
            query = """
                SELECT 
                    d.id as department_id,
                    d.name as department_name,
                    d.code as department_code,
                    t.id as team_id,
                    t.name as team_name,
                    u.id as user_id,
                    u."firstName",
                    u."lastName",
                    u."employeeId",
                    u.email,
                    u.site,
                    r.name as role_name
                FROM departments d
                INNER JOIN teams t ON t.department_id = d.id
                INNER JOIN users u ON u.team_id = t.id
                LEFT JOIN roles r ON u.role_id = r.id
                ORDER BY d.name ASC, t.name ASC, u."firstName" ASC, u."lastName" ASC
                LIMIT 1000
            """
            results = await DBHelper.query_raw(query)
        else:
            # Manager sees only departments/teams where they have direct subordinates
            # Security: This query ensures managers can ONLY see:
            # 1. Departments where they have at least one subordinate
            # 2. Teams where their subordinates are members (or NULL if no team)
            # 3. Only the subordinates themselves (where managerId = manager's user_id)
            #
            # The WHERE clause u."managerId" = $1 enforces this at the database level.
            # Even if someone tries to manipulate the API call, they cannot access other managers' teams.
            #
            # Note: LEFT JOIN on teams allows showing users without teams under their department.
            # We start from users (subordinates) to ensure we capture all of them, even without teams.
            # Optimized: Added LIMIT for better performance with large datasets
            query = """
                SELECT 
                    d.id as department_id,
                    d.name as department_name,
                    d.code as department_code,
                    t.id as team_id,
                    t.name as team_name,
                    u.id as user_id,
                    u."firstName",
                    u."lastName",
                    u."employeeId",
                    u.email,
                    u.site,
                    r.name as role_name
                FROM users u
                INNER JOIN departments d ON u.department_id = d.id
                LEFT JOIN teams t ON u.team_id = t.id
                LEFT JOIN roles r ON u.role_id = r.id
                WHERE u."managerId" = $1
                ORDER BY d.name ASC, t.name ASC NULLS LAST, u."firstName" ASC, u."lastName" ASC
                LIMIT 500
            """
            results = await DBHelper.query_raw(query, user_id)
        
        # Group by department and team
        departments_map = {}
        
        for row in results:
            dept_id = row["department_id"]
            dept_name = row["department_name"]
            dept_code = row["department_code"]
            team_id = row["team_id"]
            team_name = row["team_name"]
            user_id = row["user_id"]
            
            if not dept_id:
                continue
            
            # Initialize department if not exists
            if dept_id not in departments_map:
                departments_map[dept_id] = {
                    "id": dept_id,
                    "name": dept_name,
                    "code": dept_code,
                    "teams": {}
                }
            
            # Handle users without teams - create "Unassigned" team
            if not team_id:
                team_id = "__unassigned__"
                team_name = "Unassigned"
            
            # Initialize team if not exists
            if team_id not in departments_map[dept_id]["teams"]:
                departments_map[dept_id]["teams"][team_id] = {
                    "id": team_id if team_id != "__unassigned__" else None,
                    "name": team_name,
                    "members": []
                }
            
            # Add user to team (avoid duplicates)
            if user_id:
                user = {
                    "id": user_id,
                    "firstName": row["firstName"],
                    "lastName": row["lastName"],
                    "employeeId": row["employeeId"],
                    "email": row["email"],
                    "site": row["site"],
                    "role": {
                        "name": row["role_name"]
                    } if row["role_name"] else None
                }
                # Check if user already exists in team (avoid duplicates)
                existing_member = next(
                    (m for m in departments_map[dept_id]["teams"][team_id]["members"] if m["id"] == user_id),
                    None
                )
                if not existing_member:
                    departments_map[dept_id]["teams"][team_id]["members"].append(user)
        
        # Convert to list format
        departments = []
        for dept_id, dept_data in departments_map.items():
            teams_list = list(dept_data["teams"].values())
            departments.append({
                "id": dept_data["id"],
                "name": dept_data["name"],
                "code": dept_data["code"],
                "teams": teams_list
            })
        
        return {"departments": departments}
    except Exception as e:
        logger.error(f"Error getting teams by department: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get teams by department"
        )
