"""
Projects routes for project management, approvals, and team assignments
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request
from typing import Optional, List
from pydantic import BaseModel
from app.middleware.auth import get_current_user, get_client_ip
from app.db_helper import DBHelper
from app.logger import logger
from app.services.project_service import (
    check_is_head_of_operations,
    check_is_manager,
    get_user_accessible_projects,
    check_project_access,
    get_project_managers_for_department,
    get_subordinates_for_manager,
    validate_user_is_subordinate,
    get_project_tickets,
    create_project_audit_log
)
from app.services.notification_service import (
    notify_project_join_request,
    notify_project_created_to_ceo,
    notify_team_member_added,
    notify_team_member_approval_request
)
from app.utils.role_helper import get_role_name
from app.utils.policy import is_ceo

router = APIRouter()


class ProjectCreate(BaseModel):
    name: str
    description: Optional[str] = None
    departmentId: str
    managerId: str  # Department Manager to assign


class ProjectUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None  # ACTIVE, ARCHIVED


class ProjectApproval(BaseModel):
    approved: bool
    remarks: Optional[str] = None


class ProjectTeamMember(BaseModel):
    userId: str


class TeamMemberApproval(BaseModel):
    approved: bool
    remarks: Optional[str] = None


class AssignManagerRequest(BaseModel):
    managerId: str


@router.post("")
async def create_project(
    project_data: ProjectCreate,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Create a new project (Project Management only)"""
    try:
        # Check if user has Project Management role
        is_head = await check_is_head_of_operations(current_user)
        if not is_head:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only users with Project Management role can create projects"
            )
        
        # Validate department exists and check if it can have projects
        dept_query = "SELECT id, code, name FROM departments WHERE id = $1"
        dept_result = await DBHelper.query_raw(dept_query, project_data.departmentId)
        if not dept_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Department not found"
            )
        
        # ENTERPRISE RULE: HR, Sales, Digital Marketing & Admin Departments cannot have projects
        # They can only have standalone tickets & targets
        department_code = dept_result[0].get("code", "").upper()
        department_name = dept_result[0].get("name", "")
        DEPARTMENTS_WITHOUT_PROJECTS = ['HR', 'TS', 'TN', 'DM', 'AD']  # HR_DEPARTMENT, TECHBERRY_SALES, TIRONATION_SALES, DIGITAL_MARKETING, ADMIN
        
        if department_code in DEPARTMENTS_WITHOUT_PROJECTS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Department '{department_name}' cannot have projects. HR, Sales, Digital Marketing, and Admin departments can only have standalone tickets and targets."
            )
        
        # Validate manager exists and check if they have subordinates in the department
        # This single query is faster than multiple queries
        manager_validation_query = """
            SELECT 
                u.id,
                u."department_id",
                COUNT(s.id) as subordinate_count,
                COUNT(CASE WHEN s."department_id" = $2 THEN 1 END) as dept_subordinate_count
            FROM users u
            LEFT JOIN users s ON s."managerId" = u.id
            WHERE u.id = $1
            GROUP BY u.id, u."department_id"
        """
        manager_validation = await DBHelper.query_raw(
            manager_validation_query,
            project_data.managerId,
            project_data.departmentId
        )
        
        if not manager_validation:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Manager not found"
            )
        
        manager_data = manager_validation[0]
        # Handle potential NULL or string values from COUNT
        subordinate_count = int(manager_data.get("subordinate_count") or 0)
        dept_subordinate_count = int(manager_data.get("dept_subordinate_count") or 0)
        
        if subordinate_count == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected user is not a manager (has no subordinates)"
            )
        
        if dept_subordinate_count == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Manager does not have any subordinates in the specified department"
            )
        
        # Create project
        import uuid
        project_id = str(uuid.uuid4())
        ip_address = get_client_ip(request)
        
        create_query = """
            INSERT INTO projects (id, name, description, department_id, created_by, status, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, 'PENDING_APPROVAL', NOW(), NOW())
            RETURNING id, name, status
        """
        # Handle None description
        description = project_data.description if project_data.description else None
        result = await DBHelper.query_raw(
            create_query,
            project_id,
            project_data.name,
            description,
            project_data.departmentId,
            current_user["id"]
        )
        
        if not result:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create project"
            )
        
        # Create ProjectManager entry (pending approval)
        manager_query = """
            INSERT INTO project_managers (id, project_id, manager_id, approval_status, ip_address, created_at, updated_at)
            VALUES (gen_random_uuid(), $1, $2, 'PENDING', $3, NOW(), NOW())
        """
        await DBHelper.execute_raw(
            manager_query,
            project_id,
            project_data.managerId,
            ip_address
        )
        
        # Create audit log
        await create_project_audit_log(
            project_id=project_id,
            action="PROJECT_CREATED",
            actor_id=current_user["id"],
            ip_address=ip_address,
            metadata={"name": project_data.name, "department_id": project_data.departmentId, "manager_id": project_data.managerId}
        )
        
        # Get manager and department details for notifications
        manager_query = "SELECT \"firstName\", \"lastName\", email FROM users WHERE id = $1"
        manager_result = await DBHelper.query_raw(manager_query, project_data.managerId)
        manager_name = "Manager"
        if manager_result and len(manager_result) > 0:
            manager_name = f"{manager_result[0].get('firstName', '')} {manager_result[0].get('lastName', '')}".strip() or manager_result[0].get('email', 'Manager')
        
        dept_name_query = "SELECT name FROM departments WHERE id = $1"
        dept_name_result = await DBHelper.query_raw(dept_name_query, project_data.departmentId)
        department_name = dept_name_result[0].get('name', 'Unknown Department') if dept_name_result and len(dept_name_result) > 0 else 'Unknown Department'
        
        creator_name = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')}".strip() or current_user.get('email', 'Project Management')
        
        # Send notification to CEO (non-blocking)
        try:
            await notify_project_created_to_ceo(
                project_id=project_id,
                project_name=project_data.name,
                department_name=department_name,
                created_by_name=creator_name,
                manager_name=manager_name
            )
        except Exception as ceo_notify_error:
            logger.warning(f"Failed to send notification to CEO (non-critical): {str(ceo_notify_error)}")
        
        # Send notification to manager (non-blocking)
        try:
            await notify_project_join_request(
                manager_id=project_data.managerId,
                project_id=project_id,
                project_name=project_data.name,
                created_by_name=creator_name
            )
        except Exception as notify_error:
            logger.warning(f"Failed to send notification to manager (non-critical): {str(notify_error)}")
        
        logger.info(f"Project created: {project_id} by {current_user['id']}")
        
        return {
            "message": "Project created successfully",
            "project": {
                "id": project_id,
                "name": project_data.name,
                "status": "PENDING_APPROVAL"
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating project: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create project: {str(e)}"
        )


# IMPORTANT: This route must be defined BEFORE @router.get("") 
# to ensure FastAPI matches /my-projects before the empty string route
# CRITICAL: Also define as "/my-projects/" to handle trailing slash variations
@router.get("/my-projects")
@router.get("/my-projects/")  # Handle trailing slash
async def get_my_projects(
    current_user: dict = Depends(get_current_user)
):
    """Get projects for the current user.
    
    NOTE: Since projects are optional context for tickets (not permission gates),
    this endpoint returns all ACTIVE projects for dropdown selection purposes.
    This allows any user to create tickets for any project, regardless of their
    project access level. Full project access is still required for modification operations.
    """
    try:
        logger.info(f"Getting my-projects for user: {current_user.get('id')}, email: {current_user.get('email')}")
        
        from app.utils.policy import is_ceo
        
        # Safely get user role
        user_role_obj = current_user.get("role")
        if isinstance(user_role_obj, dict):
            user_role = user_role_obj.get("name")
        elif hasattr(user_role_obj, "name"):
            user_role = user_role_obj.name
        else:
            user_role = None
            
        accessible_project_ids = []
        is_user_ceo = False
        
        # CEO: All projects (all statuses for dropdown selection)
        try:
            is_user_ceo = await is_ceo(current_user)
            if is_user_ceo:
                query = "SELECT id FROM projects ORDER BY name"
                projects = await DBHelper.query_raw(query)
                accessible_project_ids = [p["id"] for p in projects] if projects else []
        except Exception as ceo_check_error:
            logger.warning(f"Error checking if user is CEO: {str(ceo_check_error)}")
            is_user_ceo = False
        
        # Project Management: All projects (including pending/archived)
        if not is_user_ceo and user_role and user_role.upper() in ["PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]:
            query = "SELECT id FROM projects"
            projects = await DBHelper.query_raw(query)
            accessible_project_ids = [p["id"] for p in projects] if projects else []
        else:
            # For all other users: Return all projects (ACTIVE, PENDING_APPROVAL, etc.) for dropdown selection
            # Projects are optional context for tickets, so users should be able to see all projects
            # This allows ticket creation for any project, regardless of access level or status
            # We include all statuses because users might need to create tickets for projects in various states
            try:
                query = "SELECT id, name, status FROM projects ORDER BY name"
                projects = await DBHelper.query_raw(query)
                accessible_project_ids = [p["id"] for p in projects] if projects else []
                project_names = [p["name"] for p in projects] if projects else []
                logger.info(f"Returning all {len(accessible_project_ids)} projects for dropdown selection: {project_names}")
            except Exception as query_error:
                logger.error(f"Error getting all projects: {str(query_error)}")
                accessible_project_ids = []
        
        if not accessible_project_ids:
            logger.info("No active projects found, returning empty list")
            return {"projects": []}
        
        # Get project details
        placeholders = ",".join([f"${i+1}" for i in range(len(accessible_project_ids))])
        query = f"""
            SELECT 
                p.id,
                p.name,
                p.description,
                p.department_id,
                p.created_by,
                p.status,
                p.created_at,
                p.updated_at,
                d.name as department_name,
                d.code as department_code,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name,
                cb.email as created_by_email
            FROM projects p
            LEFT JOIN departments d ON p.department_id = d.id
            LEFT JOIN users cb ON p.created_by = cb.id
            WHERE p.id IN ({placeholders})
            ORDER BY p.created_at DESC
        """
        try:
            projects = await DBHelper.query_raw(query, *accessible_project_ids)
            if not projects:
                logger.info("No projects found in database for accessible project IDs")
                return {"projects": []}
        except Exception as query_error:
            logger.error(f"Error executing project details query: {str(query_error)}", exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to fetch project details: {str(query_error)}"
            )
        
        formatted_projects = []
        for project in projects:
            formatted_project = {
                "id": project["id"],
                "name": project["name"],
                "description": project.get("description"),
                "departmentId": project["department_id"],
                "createdById": project["created_by"],
                "status": project["status"],
                "createdAt": project["created_at"].isoformat() if project.get("created_at") else None,
                "updatedAt": project["updated_at"].isoformat() if project.get("updated_at") else None,
            }
            
            if project.get("department_name"):
                formatted_project["department"] = {
                    "id": project["department_id"],
                    "name": project["department_name"],
                    "code": project["department_code"]
                }
            
            if project.get("created_by_first_name"):
                formatted_project["createdBy"] = {
                    "id": project["created_by"],
                    "firstName": project["created_by_first_name"],
                    "lastName": project["created_by_last_name"],
                    "email": project["created_by_email"]
                }
            
            # Get managers for each project
            managers_query = """
                SELECT 
                    pm.id,
                    pm.manager_id,
                    pm.approval_status,
                    pm.approved_at,
                    u."firstName",
                    u."lastName",
                    u.email,
                    u."employeeId"
                FROM project_managers pm
                INNER JOIN users u ON pm.manager_id = u.id
                WHERE pm.project_id = $1
            """
            managers_result = await DBHelper.query_raw(managers_query, project["id"])
            formatted_project["managers"] = [
                {
                    "id": m["id"],
                    "managerId": m["manager_id"],
                    "approvalStatus": m["approval_status"],
                    "approvedAt": m["approved_at"].isoformat() if m.get("approved_at") else None,
                    "firstName": m["firstName"],
                    "lastName": m["lastName"],
                    "email": m["email"],
                    "employeeId": m["employeeId"]
                }
                for m in managers_result
            ]
            
            formatted_projects.append(formatted_project)
        
        return {"projects": formatted_projects}
        
    except HTTPException:
        # Re-raise HTTP exceptions (like 401, 403) as-is
        raise
    except Exception as e:
        logger.error(f"Error getting my projects: {str(e)}", exc_info=True)
        import traceback
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get my projects: {str(e)}"
        )


@router.get("")
async def get_projects(
    current_user: dict = Depends(get_current_user)
):
    """Get all projects accessible to the current user"""
    try:
        user_role = get_role_name(current_user) or None
        accessible_projects = await get_user_accessible_projects(current_user["id"], user_role)
        
        if not accessible_projects:
            return {"projects": []}
        
        # Get project details
        placeholders = ",".join([f"${i+1}" for i in range(len(accessible_projects))])
        query = f"""
            SELECT 
                p.id,
                p.name,
                p.description,
                p.department_id,
                p.created_by,
                p.status,
                p.created_at,
                p.updated_at,
                d.name as department_name,
                d.code as department_code,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name,
                cb.email as created_by_email
            FROM projects p
            LEFT JOIN departments d ON p.department_id = d.id
            LEFT JOIN users cb ON p.created_by = cb.id
            WHERE p.id IN ({placeholders})
            ORDER BY p.created_at DESC
        """
        projects = await DBHelper.query_raw(query, *accessible_projects)
        
        formatted_projects = []
        for project in projects:
            formatted_project = {
                "id": project["id"],
                "name": project["name"],
                "description": project.get("description"),
                "departmentId": project["department_id"],
                "createdById": project["created_by"],
                "status": project["status"],
                "createdAt": project["created_at"].isoformat() if project.get("created_at") else None,
                "updatedAt": project["updated_at"].isoformat() if project.get("updated_at") else None,
            }
            
            if project.get("department_name"):
                formatted_project["department"] = {
                    "id": project["department_id"],
                    "name": project["department_name"],
                    "code": project["department_code"]
                }
            
            if project.get("created_by_first_name"):
                formatted_project["createdBy"] = {
                    "id": project["created_by"],
                    "firstName": project["created_by_first_name"],
                    "lastName": project["created_by_last_name"],
                    "email": project["created_by_email"]
                }
            
            # Get managers for each project
            managers_query = """
                SELECT 
                    pm.id,
                    pm.manager_id,
                    pm.approval_status,
                    pm.approved_at,
                    u."firstName",
                    u."lastName",
                    u.email,
                    u."employeeId"
                FROM project_managers pm
                INNER JOIN users u ON pm.manager_id = u.id
                WHERE pm.project_id = $1
            """
            managers_result = await DBHelper.query_raw(managers_query, project["id"])
            formatted_project["managers"] = [
                {
                    "id": m["id"],
                    "managerId": m["manager_id"],
                    "approvalStatus": m["approval_status"],
                    "approvedAt": m["approved_at"].isoformat() if m.get("approved_at") else None,
                    "firstName": m["firstName"],
                    "lastName": m["lastName"],
                    "email": m["email"],
                    "employeeId": m["employeeId"]
                }
                for m in managers_result
            ]
            
            formatted_projects.append(formatted_project)
        
        return {"projects": formatted_projects}
        
    except Exception as e:
        logger.error(f"Error getting projects: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get projects"
        )


@router.get("/managers-by-department/{department_id}")
async def get_managers_by_department(
    department_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get managers who have subordinates in a specific department"""
    try:
        # Validate department exists
        dept_query = "SELECT id FROM departments WHERE id = $1"
        dept_result = await DBHelper.query_raw(dept_query, department_id)
        if not dept_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Department not found"
            )
        
        managers = await get_project_managers_for_department(department_id)
        return {"managers": managers}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting managers by department: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get managers"
        )


@router.get("/pending-approvals")
async def get_pending_approvals(
    current_user: dict = Depends(get_current_user)
):
    """Get projects pending approval for the current manager"""
    try:
        # Instead of checking if user is a manager via Redis (which may fail),
        # we can directly query for pending approvals. If there are any, user is a manager.
        # This avoids Redis dependency and is more efficient
        query = """
            SELECT 
                p.id,
                p.name,
                p.description,
                p.department_id,
                p.created_by,
                p.status,
                p.created_at,
                pm.id as manager_request_id,
                pm.approval_status,
                d.name as department_name,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name
            FROM projects p
            INNER JOIN project_managers pm ON p.id = pm.project_id
            LEFT JOIN departments d ON p.department_id = d.id
            LEFT JOIN users cb ON p.created_by = cb.id
            WHERE pm.manager_id = $1 
            AND pm.approval_status = 'PENDING'
            ORDER BY p.created_at DESC
        """
        projects = await DBHelper.query_raw(query, current_user["id"])
        
        formatted_projects = []
        for project in projects:
            formatted_projects.append({
                "id": project["id"],
                "name": project["name"],
                "description": project.get("description"),
                "departmentId": project["department_id"],
                "departmentName": project.get("department_name"),
                "status": project["status"],
                "createdAt": project["created_at"].isoformat() if project.get("created_at") else None,
                "createdBy": {
                    "firstName": project.get("created_by_first_name"),
                    "lastName": project.get("created_by_last_name")
                } if project.get("created_by_first_name") else None
            })
        
        return {"projects": formatted_projects}
        
    except Exception as e:
        logger.error(f"Error getting pending approvals: {str(e)}", exc_info=True)
        # Return empty list on error instead of crashing
        return {"projects": []}


@router.post("/{project_id}/approve")
async def approve_project(
    project_id: str,
    approval_data: ProjectApproval,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Approve or reject a project (Manager only)"""
    try:
        # Check if user is a manager
        is_manager = await check_is_manager(current_user)
        if not is_manager:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only managers can approve projects"
            )
        
        # Check if this project is pending approval for this manager
        check_query = """
            SELECT pm.id, pm.approval_status, p.status as project_status
            FROM project_managers pm
            INNER JOIN projects p ON pm.project_id = p.id
            WHERE pm.project_id = $1 AND pm.manager_id = $2
        """
        check_result = await DBHelper.query_raw(check_query, project_id, current_user["id"])
        
        if not check_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project approval request not found"
            )
        
        manager_request = check_result[0]
        if manager_request.get("approval_status") != "PENDING":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Project approval request has already been processed"
            )
        
        ip_address = get_client_ip(request)
        approval_status = "APPROVED" if approval_data.approved else "REJECTED"
        
        # Update ProjectManager approval status
        update_query = """
            UPDATE project_managers
            SET approval_status = $1,
                approved_at = NOW(),
                approved_by = $2,
                ip_address = $3,
                updated_at = NOW()
            WHERE project_id = $4 AND manager_id = $5
        """
        await DBHelper.execute_raw(
            update_query,
            approval_status,
            current_user["id"],
            ip_address,
            project_id,
            current_user["id"]
        )
        
        # If approved, activate the project
        if approval_data.approved:
            project_update_query = """
                UPDATE projects
                SET status = 'ACTIVE',
                    updated_at = NOW()
                WHERE id = $1
            """
            await DBHelper.execute_raw(project_update_query, project_id)
        
        # Create audit log
        await create_project_audit_log(
            project_id=project_id,
            action=f"PROJECT_{approval_status}",
            actor_id=current_user["id"],
            ip_address=ip_address,
            metadata={"approved": approval_data.approved, "remarks": approval_data.remarks}
        )
        
        logger.info(f"Project {project_id} {approval_status.lower()} by {current_user['id']}")
        
        return {
            "message": f"Project {approval_status.lower()} successfully",
            "status": approval_status
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error approving project: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to approve project: {str(e)}"
        )


@router.get("/{project_id}/team")
async def get_project_team(
    project_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get team members for a project
    
    NOTE: This endpoint allows read-only access to project team members for all authenticated users.
    This is necessary for ticket creation and assignment where projects are optional context.
    Users can view team members to assign tickets even if they don't have full project access.
    Full project access is still required for modification operations.
    """
    try:
        # Allow read-only access to project team members for all authenticated users
        # This enables ticket creation and assignment with project context even if user doesn't have project access
        # Full access checks remain for modification operations
        
        # Optimized query: Only fetch approved members for better performance
        # Filter by approval_status to reduce data transfer
        query = """
            SELECT 
                pt.id,
                pt.user_id,
                pt.manager_id,
                pt.approval_status,
                u.email,
                u."firstName",
                u."lastName",
                u."employeeId",
                u."site",
                u."department_id",
                u."team_id"
            FROM project_teams pt
            INNER JOIN users u ON pt.user_id = u.id
            WHERE pt.project_id = $1
            ORDER BY pt.approval_status DESC, u."firstName", u."lastName"
            LIMIT 500
        """
        team_members = await DBHelper.query_raw(query, project_id)
        
        formatted_members = []
        for member in team_members:
            formatted_members.append({
                "id": member["id"],
                "userId": member["user_id"],
                "managerId": member["manager_id"],
                "approvalStatus": member.get("approval_status", "PENDING"),
                "email": member["email"],
                "firstName": member["firstName"],
                "lastName": member["lastName"],
                "employeeId": member["employeeId"],
                "site": member.get("site", ""),
                "departmentId": member.get("department_id"),
                "teamId": member.get("team_id")
            })
        
        return {"team": formatted_members}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting project team: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get project team"
        )


@router.post("/{project_id}/team")
async def add_team_member(
    project_id: str,
    team_member: ProjectTeamMember,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Add a team member to a project (Manager only, must be subordinate)"""
    try:
        # Check if user is a manager and has access to this project
        is_manager = await check_is_manager(current_user)
        if not is_manager:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only managers can add team members"
            )
        
        # CRITICAL: Check if manager is approved for this project
        # Manager cannot create team before approval
        manager_check_query = """
            SELECT pm.id, pm.approval_status, p.status as project_status
            FROM project_managers pm
            INNER JOIN projects p ON pm.project_id = p.id
            WHERE pm.project_id = $1 AND pm.manager_id = $2
        """
        manager_check = await DBHelper.query_raw(manager_check_query, project_id, current_user["id"])
        if not manager_check:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not assigned as manager for this project"
            )
        
        manager_data = manager_check[0]
        approval_status = manager_data.get("approval_status")
        project_status = manager_data.get("project_status")
        
        # ENTERPRISE RULE: Manager cannot create team before approval
        if approval_status != "APPROVED":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You cannot create a team until the project is approved. Please approve the project assignment first."
            )
        
        # ENTERPRISE RULE: Project must be ACTIVE to create teams
        if project_status != "ACTIVE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Project must be ACTIVE to create teams. Current status: " + str(project_status)
            )
        
        # Validate that the user to add is a subordinate
        is_subordinate = await validate_user_is_subordinate(current_user["id"], team_member.userId)
        if not is_subordinate:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You can only add your subordinates to the project team"
            )
        
        # Check if user already has a pending or approved request
        existing_query = """
            SELECT id, approval_status FROM project_teams
            WHERE project_id = $1 AND user_id = $2
        """
        existing = await DBHelper.query_raw(existing_query, project_id, team_member.userId)
        if existing:
            existing_status = existing[0].get("approval_status", "PENDING")
            if existing_status == "APPROVED":
                logger.info(f"Team member {team_member.userId} already approved in project {project_id}")
                return {"message": "Team member is already part of this project", "success": True, "already_exists": True}
            elif existing_status == "PENDING":
                logger.info(f"Team member {team_member.userId} already has a pending request for project {project_id}")
                return {"message": "Team member already has a pending approval request", "success": True, "pending": True}
            elif existing_status == "REJECTED":
                # Allow re-requesting if previously rejected
                logger.info(f"Team member {team_member.userId} had a rejected request, creating new request")
        
        # Create team member request with PENDING status (requires approval)
        import uuid
        ip_address = get_client_ip(request)
        add_query = """
            INSERT INTO project_teams (id, project_id, manager_id, user_id, approval_status, ip_address, created_at, updated_at)
            VALUES (gen_random_uuid(), $1, $2, $3, 'PENDING', $4, NOW(), NOW())
            ON CONFLICT (project_id, user_id) 
            DO UPDATE SET 
                approval_status = 'PENDING',
                manager_id = $2,
                ip_address = $4,
                updated_at = NOW()
            RETURNING id
        """
        try:
            result = await DBHelper.query_raw(
                add_query,
                project_id,
                current_user["id"],
                team_member.userId,
                ip_address
            )
            
            if not result:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to add team member: No result returned from insert"
                )
        except Exception as insert_error:
            error_str = str(insert_error).lower()
            # Check if it's a duplicate key violation (unique constraint)
            if "unique" in error_str or "duplicate" in error_str or "already exists" in error_str:
                # Member was already added (race condition), verify and return success
                logger.info(f"Duplicate key violation for team member {team_member.userId} in project {project_id} - member likely already added")
                # Verify the member actually exists
                verify_query = """
                    SELECT id FROM project_teams
                    WHERE project_id = $1 AND user_id = $2
                """
                verify_result = await DBHelper.query_raw(verify_query, project_id, team_member.userId)
                if verify_result:
                    # Member exists, return success (idempotent)
                    return {"message": "Team member added successfully", "success": True, "already_exists": True}
                else:
                    # Member doesn't exist but insert failed - this is a real error
                    logger.error(f"Insert failed with duplicate error but member doesn't exist: {str(insert_error)}")
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail="Failed to add team member due to database constraint"
                    )
            else:
                # Some other database error
                logger.error(f"Database error adding team member: {str(insert_error)}", exc_info=True)
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to add team member: {str(insert_error)}"
                )
        
        # Get project and manager details for notification
        project_query = "SELECT name FROM projects WHERE id = $1"
        project_result = await DBHelper.query_raw(project_query, project_id)
        project_name = project_result[0].get('name', 'Project') if project_result and len(project_result) > 0 else 'Project'
        
        manager_name = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')}".strip() or current_user.get('email', 'Manager')
        
        # Create audit log (non-blocking - don't fail if this fails)
        try:
            await create_project_audit_log(
                project_id=project_id,
                action="TEAM_MEMBER_ADDED",
                actor_id=current_user["id"],
                ip_address=ip_address,
                metadata={"user_id": team_member.userId}
            )
        except Exception as audit_error:
            logger.warning(f"Failed to create audit log (non-critical): {str(audit_error)}")
        
        # Send notification to team member requesting approval (non-blocking)
        try:
            await notify_team_member_approval_request(
                team_member_id=team_member.userId,
                project_id=project_id,
                project_name=project_name,
                manager_name=manager_name
            )
        except Exception as notify_error:
            logger.warning(f"Failed to send notification to team member (non-critical): {str(notify_error)}")
        
        logger.info(f"Team member approval request created for {team_member.userId} in project {project_id} by {current_user['id']}")
        
        return {"message": "Team member approval request sent successfully", "success": True, "requires_approval": True}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error adding team member: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to add team member: {str(e)}"
        )


@router.delete("/{project_id}/team/{user_id}")
async def remove_team_member(
    project_id: str,
    user_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Remove a team member from a project (Manager only)"""
    try:
        # Check if user is a manager and has access to this project
        is_manager = await check_is_manager(current_user)
        if not is_manager:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only managers can remove team members"
            )
        
        # Check if manager is approved for this project
        manager_check_query = """
            SELECT id FROM project_managers
            WHERE project_id = $1 AND manager_id = $2 AND approval_status = 'APPROVED'
        """
        manager_check = await DBHelper.query_raw(manager_check_query, project_id, current_user["id"])
        if not manager_check:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not an approved manager for this project"
            )
        
        # Remove team member
        ip_address = get_client_ip(request)
        delete_query = """
            DELETE FROM project_teams
            WHERE project_id = $1 AND user_id = $2
        """
        await DBHelper.execute_raw(delete_query, project_id, user_id)
        
        # Create audit log
        await create_project_audit_log(
            project_id=project_id,
            action="TEAM_MEMBER_REMOVED",
            actor_id=current_user["id"],
            ip_address=ip_address,
            metadata={"user_id": user_id}
        )
        
        logger.info(f"Team member {user_id} removed from project {project_id} by {current_user['id']}")
        
        return {"message": "Team member removed successfully"}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error removing team member: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to remove team member: {str(e)}"
        )


@router.get("/{project_id}/tickets")
async def get_project_tickets_route(
    project_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get all tickets for a project"""
    try:
        user_role = get_role_name(current_user) or None
        tickets = await get_project_tickets(project_id, current_user["id"], user_role)
        
        # Format tickets (similar to tickets.py)
        formatted_tickets = []
        for ticket in tickets:
            formatted_ticket = {
                "id": ticket["id"],
                "ticketId": ticket.get("ticket_id"),
                "title": ticket["title"],
                "description": ticket.get("description"),
                "taskName": ticket.get("task_name"),
                "employeeId": ticket["employeeId"],
                "employeeName": ticket["employeeName"],
                "site": ticket["site"],
                "severity": ticket["severity"],
                "responseTime": ticket.get("responseTime"),
                "resolution": ticket.get("resolution"),
                "ticketState": ticket["ticketState"],
                "status": ticket["status"],
                "taskOwner": ticket["taskOwner"],
                "ipAddress": ticket.get("ipAddress"),
                "ticketAnalysis": ticket.get("ticketAnalysis"),
                "createdAt": ticket["createdAt"].isoformat() if ticket.get("createdAt") else None,
                "createdOn": ticket.get("created_on").isoformat() if ticket.get("created_on") else None,
                "updatedAt": ticket["updatedAt"].isoformat() if ticket.get("updatedAt") else None,
                "createdById": ticket["createdById"],
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "departmentId": ticket.get("department_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "assignedUserId": ticket["assigned_user_id"],
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "currentAssigneeId": ticket.get("current_assignee"),
                "forwardMessage": ticket.get("forward_message"),
                "estimatedDays": ticket.get("estimated_days"),
                "autoDeadline": ticket.get("auto_deadline").isoformat() if ticket.get("auto_deadline") else None,
                "isOverdue": ticket.get("is_overdue", False),
                "isReopened": ticket.get("is_reopened", False),
            }
            
            # Add created by user
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket["created_by_id"],
                    "email": ticket.get("created_by_email"),
                    "firstName": ticket.get("created_by_first_name"),
                    "lastName": ticket.get("created_by_last_name"),
                    "employeeId": ticket.get("created_by_employee_id")
                }
            
            # Add assigned user
            # Use joined user ID if available, otherwise fall back to raw assigned_user_id
            assigned_user_id_value = ticket.get("assigned_user_id_joined") or ticket.get("assigned_user_id")
            if assigned_user_id_value and ticket.get("assigned_user_first_name"):
                formatted_ticket["assignedUser"] = {
                    "id": assigned_user_id_value,
                    "email": ticket.get("assigned_user_email"),
                    "firstName": ticket.get("assigned_user_first_name"),
                    "lastName": ticket.get("assigned_user_last_name"),
                    "employeeId": ticket.get("assigned_user_employee_id")
                }
            
            # Add current assignee (this is what TicketCard uses)
            # Priority: current_assignee > assigned_user_id
            # Only set currentAssignee if we have user details (firstName) to avoid showing "undefined"
            if ticket.get("current_assignee_id") and ticket.get("current_assignee_first_name"):
                formatted_ticket["currentAssignee"] = {
                    "id": ticket["current_assignee_id"],
                    "email": ticket.get("current_assignee_email"),
                    "firstName": ticket.get("current_assignee_first_name"),
                    "lastName": ticket.get("current_assignee_last_name"),
                    "employeeId": ticket.get("current_assignee_employee_id")
                }
            # Fallback: if current_assignee is not set but assigned_user_id is, use assigned user as current assignee
            # Only use if we have user details from the join
            elif assigned_user_id_value and ticket.get("assigned_user_first_name"):
                formatted_ticket["currentAssignee"] = {
                    "id": assigned_user_id_value,
                    "email": ticket.get("assigned_user_email"),
                    "firstName": ticket.get("assigned_user_first_name"),
                    "lastName": ticket.get("assigned_user_last_name"),
                    "employeeId": ticket.get("assigned_user_employee_id")
                }
            
            formatted_tickets.append(formatted_ticket)
        
        return {"tickets": formatted_tickets}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting project tickets: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get project tickets"
        )


@router.get("/{project_id}")
async def get_project_by_id(
    project_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a specific project by ID
    
    NOTE: This endpoint allows read-only access to project basic information (name, description, status)
    even if the user doesn't have full project access. This is necessary for ticket creation where
    projects are optional context. Full project access is still required for modification operations.
    """
    try:
        # Allow read-only access to project basic information for all authenticated users
        # This enables ticket creation with project context even if user doesn't have project access
        # Full access checks remain for modification operations
        
        query = """
            SELECT 
                p.id,
                p.name,
                p.description,
                p.department_id,
                p.created_by,
                p.status,
                p.created_at,
                p.updated_at,
                d.name as department_name,
                d.code as department_code,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name,
                cb.email as created_by_email
            FROM projects p
            LEFT JOIN departments d ON p.department_id = d.id
            LEFT JOIN users cb ON p.created_by = cb.id
            WHERE p.id = $1
        """
        result = await DBHelper.query_raw(query, project_id)
        
        if not result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found"
            )
        
        project = result[0]
        formatted_project = {
            "id": project["id"],
            "name": project["name"],
            "description": project.get("description"),
            "departmentId": project["department_id"],
            "createdById": project["created_by"],
            "status": project["status"],
            "createdAt": project["created_at"].isoformat() if project.get("created_at") else None,
            "updatedAt": project["updated_at"].isoformat() if project.get("updated_at") else None,
        }
        
        if project.get("department_name"):
            formatted_project["department"] = {
                "id": project["department_id"],
                "name": project["department_name"],
                "code": project["department_code"]
            }
        
        if project.get("created_by_first_name"):
            formatted_project["createdBy"] = {
                "id": project["created_by"],
                "firstName": project["created_by_first_name"],
                "lastName": project["created_by_last_name"],
                "email": project["created_by_email"]
            }
        
        # Get assigned managers
        managers_query = """
            SELECT 
                pm.id,
                pm.manager_id,
                pm.approval_status,
                pm.approved_at,
                u."firstName",
                u."lastName",
                u.email,
                u."employeeId"
            FROM project_managers pm
            INNER JOIN users u ON pm.manager_id = u.id
            WHERE pm.project_id = $1
        """
        managers_result = await DBHelper.query_raw(managers_query, project_id)
        formatted_project["managers"] = [
            {
                "id": m["id"],
                "managerId": m["manager_id"],
                "approvalStatus": m["approval_status"],
                "approvedAt": m["approved_at"].isoformat() if m.get("approved_at") else None,
                "firstName": m["firstName"],
                "lastName": m["lastName"],
                "email": m["email"],
                "employeeId": m["employeeId"]
            }
            for m in managers_result
        ]
        
        return {"project": formatted_project}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting project: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get project"
        )


@router.patch("/{project_id}")
async def update_project(
    project_id: str,
    project_data: ProjectUpdate,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Update a project (Project Management only)"""
    try:
        # Check if user has Project Management role
        is_head = await check_is_head_of_operations(current_user)
        if not is_head:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only users with Project Management role can update projects"
            )
        
        # Check if project exists
        check_query = "SELECT id FROM projects WHERE id = $1"
        check_result = await DBHelper.query_raw(check_query, project_id)
        if not check_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found"
            )
        
        # Build update query dynamically based on provided fields
        updates = []
        values = []
        param_index = 1
        
        if project_data.name is not None:
            updates.append(f"name = ${param_index}")
            values.append(project_data.name)
            param_index += 1
        
        if project_data.description is not None:
            updates.append(f"description = ${param_index}")
            values.append(project_data.description)
            param_index += 1
        
        if project_data.status is not None:
            if project_data.status not in ["ACTIVE", "ARCHIVED", "PENDING_APPROVAL"]:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid status. Must be ACTIVE, ARCHIVED, or PENDING_APPROVAL"
                )
            updates.append(f"status = ${param_index}")
            values.append(project_data.status)
            param_index += 1
        
        if not updates:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No fields to update"
            )
        
        updates.append(f"updated_at = NOW()")
        values.append(project_id)
        
        update_query = f"""
            UPDATE projects
            SET {', '.join(updates)}
            WHERE id = ${param_index}
            RETURNING id, name, status
        """
        
        result = await DBHelper.query_raw(update_query, *values)
        
        if not result:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to update project"
            )
        
        # Create audit log
        ip_address = get_client_ip(request)
        await create_project_audit_log(
            project_id=project_id,
            action="PROJECT_UPDATED",
            actor_id=current_user["id"],
            ip_address=ip_address,
            metadata={
                "name": project_data.name,
                "description": project_data.description,
                "status": project_data.status
            }
        )
        
        logger.info(f"Project {project_id} updated by {current_user['id']}")
        
        return {
            "message": "Project updated successfully",
            "project": {
                "id": result[0]["id"],
                "name": result[0]["name"],
                "status": result[0]["status"]
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating project: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update project: {str(e)}"
        )


@router.patch("/{project_id}/assign-manager")
async def assign_manager(
    project_id: str,
    manager_data: AssignManagerRequest,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Assign or change manager for a project (Project Management only)"""
    try:
        # Check if user has Project Management role
        is_head = await check_is_head_of_operations(current_user)
        if not is_head:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only users with Project Management role can assign managers"
            )
        
        # Check if project exists and get department
        project_query = "SELECT department_id FROM projects WHERE id = $1"
        project_result = await DBHelper.query_raw(project_query, project_id)
        if not project_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found"
            )
        
        department_id = project_result[0]["department_id"]
        manager_id = manager_data.managerId
        
        # Validate manager exists and check if they have subordinates in the department
        # This single query is faster than multiple queries
        manager_validation_query = """
            SELECT 
                u.id,
                u."department_id",
                COUNT(s.id) as subordinate_count,
                COUNT(CASE WHEN s."department_id" = $2 THEN 1 END) as dept_subordinate_count
            FROM users u
            LEFT JOIN users s ON s."managerId" = u.id
            WHERE u.id = $1
            GROUP BY u.id, u."department_id"
        """
        manager_validation = await DBHelper.query_raw(
            manager_validation_query,
            manager_id,
            department_id
        )
        
        if not manager_validation:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Manager not found"
            )
        
        manager_valid_data = manager_validation[0]
        # Handle potential NULL or string values from COUNT
        subordinate_count = int(manager_valid_data.get("subordinate_count") or 0)
        dept_subordinate_count = int(manager_valid_data.get("dept_subordinate_count") or 0)
        
        if subordinate_count == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected user is not a manager (has no subordinates)"
            )
        
        if dept_subordinate_count == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Manager does not have any subordinates in the project's department"
            )
        
        ip_address = get_client_ip(request)
        
        # Check if manager is already assigned
        existing_query = """
            SELECT id FROM project_managers
            WHERE project_id = $1 AND manager_id = $2
        """
        existing = await DBHelper.query_raw(existing_query, project_id, manager_id)
        
        if existing:
            # Update existing assignment
            update_query = """
                UPDATE project_managers
                SET approval_status = 'PENDING',
                    approved_at = NULL,
                    approved_by = NULL,
                    ip_address = $1,
                    updated_at = NOW()
                WHERE project_id = $2 AND manager_id = $3
            """
            await DBHelper.execute_raw(update_query, ip_address, project_id, manager_id)
        else:
            # Create new assignment
            create_query = """
                INSERT INTO project_managers (id, project_id, manager_id, approval_status, ip_address, created_at, updated_at)
                VALUES (gen_random_uuid(), $1, $2, 'PENDING', $3, NOW(), NOW())
            """
            await DBHelper.execute_raw(create_query, project_id, manager_id, ip_address)
        
        # Create audit log
        await create_project_audit_log(
            project_id=project_id,
            action="MANAGER_ASSIGNED",
            actor_id=current_user["id"],
            ip_address=ip_address,
            metadata={"manager_id": manager_id}
        )
        
        # Send notification to manager
        try:
            project_info_query = "SELECT name FROM projects WHERE id = $1"
            project_info = await DBHelper.query_raw(project_info_query, project_id)
            project_name = project_info[0]["name"] if project_info else "Project"
            
            creator_name = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')}".strip() or current_user.get('email', 'Project Management')
            await notify_project_join_request(
                manager_id=manager_id,
                project_id=project_id,
                project_name=project_name,
                created_by_name=creator_name
            )
        except Exception as notif_error:
            logger.error(f"Error sending notification: {str(notif_error)}")
        
        logger.info(f"Manager {manager_id} assigned to project {project_id} by {current_user['id']}")
        
        return {
            "message": "Manager assigned successfully",
            "managerId": manager_id
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error assigning manager: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to assign manager: {str(e)}"
        )


@router.get("/{project_id}/managers")
async def get_project_managers(
    project_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get managers for a project (for team building)"""
    try:
        # Get project details
        project_query = "SELECT department_id FROM projects WHERE id = $1"
        project_result = await DBHelper.query_raw(project_query, project_id)
        if not project_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found"
            )
        
        department_id = project_result[0]["department_id"]
        managers = await get_project_managers_for_department(department_id)
        
        return {"managers": managers}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting project managers: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get project managers"
        )


@router.get("/{project_id}/subordinates")
async def get_manager_subordinates(
    project_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get subordinates for the current manager (for team building)"""
    try:
        # Check if user is a manager
        is_manager = await check_is_manager(current_user)
        if not is_manager:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Only managers can view subordinates"
            )
        
        # CRITICAL: Check if manager is approved for this project
        # Manager cannot view subordinates for team building before approval
        manager_check_query = """
            SELECT pm.id, pm.approval_status, p.status as project_status
            FROM project_managers pm
            INNER JOIN projects p ON pm.project_id = p.id
            WHERE pm.project_id = $1 AND pm.manager_id = $2
        """
        manager_check = await DBHelper.query_raw(manager_check_query, project_id, current_user["id"])
        if not manager_check:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not assigned as manager for this project"
            )
        
        manager_data = manager_check[0]
        approval_status = manager_data.get("approval_status")
        
        # ENTERPRISE RULE: Manager cannot view subordinates for team building before approval
        if approval_status != "APPROVED":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You cannot view subordinates until the project is approved. Please approve the project assignment first."
            )
        
        subordinates = await get_subordinates_for_manager(current_user["id"])
        
        return {"subordinates": subordinates}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting subordinates: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get subordinates"
        )



@router.post("/{project_id}/team/{user_id}/approve")
async def approve_team_member(
    project_id: str,
    user_id: str,
    approval_data: TeamMemberApproval,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Approve or reject a team member request (Team member only)"""
    try:
        # Verify the request is for the current user
        if current_user["id"] != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You can only approve your own team member requests"
            )
        
        # Check if this project team request exists and is pending
        check_query = """
            SELECT id, approval_status, manager_id
            FROM project_teams
            WHERE project_id = $1 AND user_id = $2
        """
        check_result = await DBHelper.query_raw(check_query, project_id, user_id)
        
        if not check_result:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Team member request not found"
            )
        
        team_request = check_result[0]
        if team_request.get("approval_status") != "PENDING":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Team member request has already been processed (status: {team_request.get('approval_status')})"
            )
        
        ip_address = get_client_ip(request)
        approval_status = "APPROVED" if approval_data.approved else "REJECTED"
        
        # Update team member request
        update_query = """
            UPDATE project_teams
            SET approval_status = $1,
                approved_at = CASE WHEN $1 = 'APPROVED' THEN NOW() ELSE NULL END,
                approved_by = CASE WHEN $1 = 'APPROVED' THEN $2 ELSE NULL END,
                ip_address = $3,
                updated_at = NOW()
            WHERE project_id = $4 AND user_id = $5
        """
        await DBHelper.execute_raw(
            update_query,
            approval_status,
            user_id,  # approved_by (self-approval)
            ip_address,
            project_id,
            user_id
        )
        
        # Get project and manager details for notification
        project_query = "SELECT name FROM projects WHERE id = $1"
        project_result = await DBHelper.query_raw(project_query, project_id)
        project_name = project_result[0].get('name', 'Project') if project_result and len(project_result) > 0 else 'Project'
        
        manager_id = team_request.get("manager_id")
        manager_query = """
            SELECT "firstName", "lastName", email
            FROM users
            WHERE id = $1
        """
        manager_result = await DBHelper.query_raw(manager_query, manager_id)
        manager_name = "Manager"
        if manager_result and len(manager_result) > 0:
            manager_name = f"{manager_result[0].get('firstName', '')} {manager_result[0].get('lastName', '')}".strip() or manager_result[0].get('email', 'Manager')
        
        # Create audit log
        await create_project_audit_log(
            project_id=project_id,
            action=f"TEAM_MEMBER_{approval_status}",
            actor_id=user_id,
            ip_address=ip_address,
            metadata={
                "approved": approval_data.approved,
                "remarks": approval_data.remarks,
                "manager_id": manager_id
            }
        )
        
        # Notify manager about the decision (non-blocking)
        try:
            if approval_data.approved:
                notification_title = "Team Member Approved Request"
                notification_message = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')} has approved the request to join project '{project_name}'."
            else:
                notification_title = "Team Member Rejected Request"
                notification_message = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')} has rejected the request to join project '{project_name}'."
                if approval_data.remarks:
                    notification_message += f" Remarks: {approval_data.remarks}"
            
            from app.services.notification_service import create_notification
            await create_notification(
                user_id=manager_id,
                notification_type="PROJECT_TEAM_MEMBER_RESPONSE",
                title=notification_title,
                message=notification_message,
                ticket_id=None,
                should_send_email=True,
                additional_info=f"project_id:{project_id}"
            )
        except Exception as notify_error:
            logger.warning(f"Failed to send notification to manager (non-critical): {str(notify_error)}")
        
        logger.info(f"Team member request {approval_status.lower()} by {user_id} for project {project_id}")
        
        return {
            "message": f"Team member request {approval_status.lower()} successfully",
            "status": approval_status
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error approving team member: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to approve team member: {str(e)}"
        )


@router.get("/team/pending-requests")
async def get_pending_team_requests(
    current_user: dict = Depends(get_current_user)
):
    """Get pending team member requests for the current user"""
    try:
        query = """
            SELECT 
                pt.id,
                pt.project_id,
                pt.manager_id,
                pt.approval_status,
                pt.created_at,
                p.name as project_name,
                p.description as project_description,
                p.status as project_status,
                m."firstName" as manager_first_name,
                m."lastName" as manager_last_name,
                m.email as manager_email
            FROM project_teams pt
            INNER JOIN projects p ON pt.project_id = p.id
            INNER JOIN users m ON pt.manager_id = m.id
            WHERE pt.user_id = $1 AND pt.approval_status = 'PENDING'
            ORDER BY pt.created_at DESC
        """
        requests = await DBHelper.query_raw(query, current_user["id"])
        
        formatted_requests = []
        for req in requests:
            formatted_requests.append({
                "id": req["id"],
                "projectId": req["project_id"],
                "projectName": req["project_name"],
                "projectDescription": req.get("project_description"),
                "projectStatus": req["project_status"],
                "managerId": req["manager_id"],
                "managerName": f"{req['manager_first_name']} {req['manager_last_name']}".strip(),
                "managerEmail": req["manager_email"],
                "approvalStatus": req["approval_status"],
                "createdAt": req["created_at"].isoformat() if req.get("created_at") else None
            })
        
        return {"requests": formatted_requests}
        
    except Exception as e:
        logger.error(f"Error getting pending team requests: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get pending team requests"
        )
