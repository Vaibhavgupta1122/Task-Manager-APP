"""
Project service for managing projects, approvals, and team assignments
"""
from typing import List, Optional, Dict
from datetime import datetime
from app.db_helper import DBHelper
from app.logger import logger
from app.middleware.hierarchy import get_subordinate_ids
from fastapi import HTTPException, status


async def create_project_audit_log(
    project_id: str,
    action: str,
    actor_id: str,
    ip_address: Optional[str] = None,
    metadata: Optional[Dict] = None
):
    """Create an audit log entry for a project action"""
    try:
        import json
        metadata_json = json.dumps(metadata) if metadata else None
        
        query = """
            INSERT INTO project_audit_logs (id, project_id, action, actor_id, timestamp, ip_address, metadata)
            VALUES (gen_random_uuid(), $1, $2, $3, NOW(), $4, $5)
        """
        await DBHelper.execute_raw(query, project_id, action, actor_id, ip_address, metadata_json)
    except Exception as e:
        logger.error(f"Error creating project audit log: {str(e)}")
        # Don't fail the main operation if audit logging fails


async def check_is_head_of_operations(user: Dict) -> bool:
    """Check if user has Project Management role (formerly Head of Operations)"""
    role = user.get("role", {})
    role_name = role.get("name", "").upper() if role else ""
    # Check for Project Management role (case-insensitive), including old "Head of Operations" for backward compatibility
    return role_name in ["PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]


async def check_is_manager(user: Dict) -> bool:
    """Check if user is a manager (has subordinates)"""
    user_id = user.get("id")
    if not user_id:
        return False
    
    subordinates = await get_subordinate_ids(user_id)
    return len(subordinates) > 0


async def get_user_accessible_projects(user_id: str, user_role: Optional[str] = None) -> List[str]:
    """
    Get list of project IDs that a user can access based on their role:
    - CEO: All projects
    - Project Management: All projects
    - Manager: Projects they manage (approved)
    - Employee: Projects they are assigned to via ProjectTeam
    """
    accessible_project_ids = []
    
    # CEO and Project Management can see all projects (including old "Head of Operations" for backward compatibility)
    if user_role and user_role.upper() in ["CEO", "PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]:
        query = "SELECT id FROM projects WHERE status = 'ACTIVE'"
        projects = await DBHelper.query_raw(query)
        accessible_project_ids = [p["id"] for p in projects]
    else:
        # Managers: Projects they manage (approved)
        manager_query = """
            SELECT DISTINCT project_id 
            FROM project_managers 
            WHERE manager_id = $1 AND approval_status = 'APPROVED'
        """
        manager_projects = await DBHelper.query_raw(manager_query, user_id)
        accessible_project_ids.extend([p["project_id"] for p in manager_projects])
        
        # ENTERPRISE RULE: Employees can ONLY see projects they are assigned to via project_teams table
        # AND have APPROVED status - they see NOTHING before accepting
        team_query = """
            SELECT DISTINCT project_id 
            FROM project_teams 
            WHERE user_id = $1 AND approval_status = 'APPROVED'
        """
        team_projects = await DBHelper.query_raw(team_query, user_id)
        accessible_project_ids.extend([p["project_id"] for p in team_projects])
        
        # CRITICAL: Team members see NOTHING before accepting (PENDING or REJECTED = no access)
    
    unique_ids = list(set(accessible_project_ids))  # Remove duplicates
    return unique_ids


async def check_project_access(user_id: str, project_id: str, user_role: Optional[str] = None) -> bool:
    """Check if user has access to a specific project"""
    accessible_projects = await get_user_accessible_projects(user_id, user_role)
    return project_id in accessible_projects


async def get_project_managers_for_department(department_id: str) -> List[Dict]:
    """Get all managers who have subordinates in a department (not managers who are in the department)"""
    query = """
        SELECT DISTINCT u.id, u.email, u."firstName", u."lastName", u."employeeId", u."department_id"
        FROM users u
        WHERE EXISTS (
            SELECT 1 FROM users s 
            WHERE s."managerId" = u.id 
            AND s."department_id" = $1
        )
        ORDER BY u."firstName", u."lastName"
    """
    managers = await DBHelper.query_raw(query, department_id)
    return managers


async def get_subordinates_for_manager(manager_id: str) -> List[Dict]:
    """Get all direct and indirect subordinates for a manager"""
    subordinate_ids = await get_subordinate_ids(manager_id)
    
    if not subordinate_ids:
        return []
    
    # Get user details for subordinates
    placeholders = ",".join([f"${i+1}" for i in range(len(subordinate_ids))])
    query = f"""
        SELECT id, email, "firstName", "lastName", "employeeId", "department_id", "team_id"
        FROM users
        WHERE id IN ({placeholders})
        ORDER BY "firstName", "lastName"
    """
    subordinates = await DBHelper.query_raw(query, *subordinate_ids)
    return subordinates


async def validate_user_is_subordinate(manager_id: str, user_id: str) -> bool:
    """Validate that a user is a subordinate of the given manager"""
    subordinate_ids = await get_subordinate_ids(manager_id)
    return user_id in subordinate_ids


async def get_project_tickets(project_id: str, user_id: str, user_role: Optional[str] = None) -> List[Dict]:
    """
    Get all tickets for a project (project view filter only).
    
    CORE PRINCIPLE: This function is for project-level views only.
    Project access controls whether you can VIEW the project dashboard,
    but individual ticket access is still controlled by ticket-level permissions
    (creator, assignee, department, etc.).
    
    Note: Individual tickets returned may still need ticket-level access checks
    when accessed directly. This function only filters by project for the view.
    """
    # Check if user has access to the project (for project view only)
    # This controls project dashboard visibility, not ticket-level access
    has_access = await check_project_access(user_id, project_id, user_role)
    if not has_access:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You do not have access to this project"
        )
    
    # Get tickets for the project with user information
    query = """
        SELECT 
            t.id,
            t."ticket_id",
            t.title,
            t.description,
            t."task_name",
            t."employeeId",
            t."employeeName",
            t.site,
            t.severity,
            t."responseTime",
            t.resolution,
            t."ticketState",
            t.status,
            t."taskOwner",
            t."ipAddress",
            t."ticketAnalysis",
            t."createdAt",
            t."created_on",
            t."updatedAt",
            t."createdById",
            t."created_on_behalf_of_id",
            t."department_id",
            t."assigned_team_id",
            t."assigned_user_id",
            t."ownerApprovalPending",
            t."current_assignee",
            t."forward_message",
            t."estimated_days",
            t."auto_deadline",
            t."is_overdue",
            t."is_reopened",
            -- Created by user
            cb.id as created_by_id,
            cb.email as created_by_email,
            cb."firstName" as created_by_first_name,
            cb."lastName" as created_by_last_name,
            cb."employeeId" as created_by_employee_id,
            -- Assigned user (note: this will overwrite t."assigned_user_id" if join succeeds)
            au.id as assigned_user_id_joined,
            au.email as assigned_user_email,
            au."firstName" as assigned_user_first_name,
            au."lastName" as assigned_user_last_name,
            au."employeeId" as assigned_user_employee_id,
            -- Current assignee
            ca.id as current_assignee_id,
            ca.email as current_assignee_email,
            ca."firstName" as current_assignee_first_name,
            ca."lastName" as current_assignee_last_name,
            ca."employeeId" as current_assignee_employee_id
        FROM tickets t
        LEFT JOIN users cb ON t."createdById" = cb.id
        LEFT JOIN users au ON t."assigned_user_id" = au.id
        LEFT JOIN users ca ON t."current_assignee" = ca.id
        WHERE t."project_id" = $1
        ORDER BY t."createdAt" DESC
    """
    tickets = await DBHelper.query_raw(query, project_id)
    return tickets

