"""
Tickets routes - RESTful API Design

REST Principles Applied:
- GET  → fetch data (lists, dashboards, status, analytics) - READ-ONLY
- POST → create new records
- PUT / PATCH → update records
- DELETE → delete records

This file contains both READ and WRITE operations.
All read operations (get_tickets, get_ticket_by_id, search_tickets) use GET methods.
All write operations (create, update, delete) use POST/PATCH/DELETE methods.
"""
from fastapi import APIRouter, Depends, Query, HTTPException, Body, Request
from fastapi import status as http_status
from typing import Optional, List
from pydantic import BaseModel
import re
from app.middleware.auth import get_current_user
from app.db_helper import DBHelper
from app.logger import logger
from app.services.notification_service import (
    notify_ticket_allocated, 
    notify_ticket_reopened,
    notify_ticket_forwarded,
    notify_ticket_created,
    notify_status_changed,
    notify_severity_escalated,
    notify_comment_added,
    notify_ticket_closed
)
from app.services.project_service import get_user_accessible_projects
from app.utils.policy import (
    is_ceo,
    can_view_all_projects,
    get_visible_ticket_ids,
    can_view_ticket,
    can_update_ticket,
    can_change_severity,
    can_assign_ticket
)
from app.utils.role_helper import get_role_name
from app.services.auditLogger import (
    log_ticket_event,
    log_audit_event,
    AuditAction,
    EntityType
)
from app.middleware.auth import get_client_ip
from fastapi import Request
from app.utils.timezone import to_ist_iso
from app.services.ticket_lifecycle_service import (
    log_lifecycle_event,
    LifecycleEventType
)
from app.services.priority_engine import (
    calculate_ticket_priority,
    build_priority_context,
    validate_manual_override
)

router = APIRouter()


class TicketCreate(BaseModel):
    title: str
    description: Optional[str] = None
    employeeId: str  # REQUIRED - static employee ID
    employeeName: str  # REQUIRED - static employee name
    site: str  # REQUIRED
    impact: str = "INFORMATIONAL"  # REQUIRED - Impact level (SERVICE_DOWN, MULTIPLE_USERS, SINGLE_USER, INFORMATIONAL)
    urgency: str = "NORMAL"  # REQUIRED - Urgency level (IMMEDIATE, HIGH, NORMAL, LOW)
    assignedUserId: str
    assignedTeamId: Optional[str] = None
    departmentId: Optional[str] = None
    createdOnBehalfOfId: Optional[str] = None
    dailyTaskType: Optional[str] = None
    projectId: Optional[str] = None
    ticketAnalysis: Optional[str] = None  # REQUIRED except for service requests
    # Multi-owner support (optional features)
    isMultiOwner: Optional[bool] = False  # Enable multiple owners for this ticket
    ownerIds: Optional[List[str]] = None  # List of user IDs who own this ticket (when isMultiOwner=True)
    # Legacy field - no longer used for input, but kept for backward compatibility
    severity: Optional[str] = None  # DEPRECATED - Severity is now auto-calculated


class TicketUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    impact: Optional[str] = None  # Impact level - triggers priority recalculation
    urgency: Optional[str] = None  # Urgency level - triggers priority recalculation
    status: Optional[str] = None  # STRICT WORKFLOW: OPEN -> IN_PROGRESS -> IN_REVIEW -> COMPLETED
    resolution: Optional[str] = None  # Optional - resolution checking happens outside the app
    assignedUserId: Optional[str] = None
    currentAssigneeId: Optional[str] = None
    assignedTeamId: Optional[str] = None
    departmentId: Optional[str] = None
    forwardMessage: Optional[str] = None
    estimatedDays: Optional[int] = None
    ticketAnalysis: Optional[str] = None
    # Legacy field - kept for backward compatibility but should not be set directly
    severity: Optional[str] = None  # DEPRECATED - Use manual override endpoint instead


class TicketStatusUpdate(BaseModel):
    status: str


class TicketForward(BaseModel):
    assigneeId: str
    comment: str  # Required comment explaining why ticket is being forwarded
    message: Optional[str] = None  # Optional legacy message field (kept for backward compatibility)
    estimatedDays: Optional[int] = None


class TicketReopen(BaseModel):
    comment: str  # Required comment explaining why ticket is being reopened


class TicketComment(BaseModel):
    comment: str


class PriorityOverride(BaseModel):
    severity: str  # P1, P2, P3, or P4
    reason: str  # Mandatory reason for override


@router.get("/created-by-me")
async def get_tickets_created_by_me(
    current_user: dict = Depends(get_current_user),
    projectId: Optional[str] = Query(None, description="Filter by project ID")
):
    """
    Get all tickets created FOR the current user.
    This includes:
    - Tickets created by the user themselves (createdById = user AND created_on_behalf_of_id IS NULL)
    - Tickets created on behalf of the user by others (created_on_behalf_of_id = user)
    - Tickets where the user is one of the owners (multi-owner support via ticket_owners table)
    
    This represents "My Created Tickets" - tickets that belong to the user as the owner/creator.
    """
    try:
        user_id = current_user.get("id")
        if not user_id:
            raise HTTPException(
                status_code=http_status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated"
            )
        
        # Build query to get tickets created FOR the user
        # This includes:
        # 1. Tickets where user is the creator (traditional)
        # 2. Tickets created on behalf of the user
        # 3. Tickets where user is one of the owners (multi-owner support)
        where_conditions = [
            f'(t."created_on_behalf_of_id" = $1 OR (t."created_on_behalf_of_id" IS NULL AND t."createdById" = $1) OR to2.user_id = $1)'
        ]
        params = [user_id]
        param_idx = 2
        
        # Filter by project if specified
        if projectId:
            where_conditions.append(f't."project_id" = ${param_idx}')
            params.append(projectId)
            param_idx += 1
        
        where_clause = " AND ".join(where_conditions)
        
        query = f'''
            SELECT DISTINCT
                t.id,
                t."ticket_id",
                t.title,
                t.description,
                t."employeeId",
                t."employeeName",
                t.site,
                t.severity,
                t.status,
                t."ticketState",
                t."assigned_user_id",
                t."assigned_team_id",
                t."department_id",
                t."project_id",
                t."createdById",
                t."current_assignee",
                t."ownerApprovalPending",
                t."createdAt",
                t."updatedAt",
                -- Assigned user
                au.id as assigned_user_id,
                au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name,
                au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                -- Created by user
                cb.id as created_by_id,
                cb.email as created_by_email,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name,
                -- Department
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                -- Project
                p.id as project_id,
                p.name as project_name,
                p.description as project_description
            FROM tickets t
            LEFT JOIN ticket_owners to2 ON t.id = to2.ticket_id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN projects p ON t."project_id" = p.id
            WHERE {where_clause}
            ORDER BY t."createdAt" DESC
        '''
        
        tickets = await DBHelper.query_raw(query, *params)
        
        formatted_tickets = []
        for ticket in tickets:
            formatted_ticket = {
                "id": ticket["id"],
                "ticketId": ticket.get("ticket_id"),
                "title": ticket["title"],
                "description": ticket.get("description"),
                "employeeId": ticket.get("employeeId"),
                "employeeName": ticket.get("employeeName"),
                "site": ticket.get("site"),
                "severity": ticket.get("severity"),
                "status": ticket.get("status"),
                "ticketState": ticket.get("ticketState"),
                "assignedUserId": ticket.get("assigned_user_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "departmentId": ticket.get("department_id"),
                "projectId": ticket.get("project_id"),
                "createdById": ticket.get("createdById"),
                "currentAssignee": ticket.get("current_assignee"),
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
            }
            
            # Add assigned user info
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket.get("assigned_user_id"),
                    "email": ticket.get("assigned_user_email"),
                    "firstName": ticket.get("assigned_user_first_name"),
                    "lastName": ticket.get("assigned_user_last_name"),
                    "employeeId": ticket.get("assigned_user_employee_id"),
                }
            
            # Add created by info
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket.get("created_by_id"),
                    "email": ticket.get("created_by_email"),
                    "firstName": ticket.get("created_by_first_name"),
                    "lastName": ticket.get("created_by_last_name"),
                }
            
            # Add department info
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket.get("department_id"),
                    "name": ticket.get("department_name"),
                    "code": ticket.get("department_code"),
                }
            
            # Add project info
            if ticket.get("project_id"):
                formatted_ticket["project"] = {
                    "id": ticket.get("project_id"),
                    "name": ticket.get("project_name"),
                    "description": ticket.get("project_description"),
                }
            
            formatted_tickets.append(formatted_ticket)
        
        # Also fetch recurring ticket configurations created by this user
        # Format them as "tickets" so they appear in the created tickets list
        recurring_where_conditions = ['rt."created_by_id" = $1']
        recurring_params = [user_id]
        recurring_param_idx = 2
        
        recurring_where_clause = " AND ".join(recurring_where_conditions)
        
        # Simple query to get recurring tickets - we'll extract JSONB data in Python
        recurring_query = f'''
            SELECT 
                rt.id,
                rt.template_data,
                rt.recurrence_type,
                rt.interval_value,
                rt.start_date,
                rt.end_date,
                rt.max_occurrences,
                rt.next_run_at,
                rt.status as recurring_status,
                rt.created_by_id,
                rt.created_at,
                rt.updated_at,
                rt.occurrence_count,
                rt.last_run_at,
                rt.time_of_day
            FROM recurring_tickets rt
            WHERE {recurring_where_clause}
            ORDER BY rt.created_at DESC
        '''
        
        try:
            recurring_tickets = await DBHelper.query_raw(recurring_query, *recurring_params)
            
            # Format recurring tickets as regular tickets for display
            for rt in recurring_tickets:
                import json
                template_data = rt.get("template_data")
                if isinstance(template_data, str):
                    try:
                        template_data = json.loads(template_data)
                    except json.JSONDecodeError:
                        template_data = {}
                elif not isinstance(template_data, dict):
                    template_data = {}
                
                # Extract IDs from template_data
                project_id = template_data.get("projectId")
                assigned_user_id = template_data.get("assignedUserId")
                department_id = template_data.get("departmentId")
                
                # Apply project filter if specified
                if projectId and project_id != projectId:
                    continue  # Skip this recurring ticket if it doesn't match the project filter
                
                # Fetch related data if IDs are available
                project_info = None
                assigned_user_info = None
                department_info = None
                
                if project_id:
                    try:
                        project_query = 'SELECT id, name, description FROM projects WHERE id = $1'
                        projects = await DBHelper.query_raw(project_query, project_id)
                        if projects:
                            project_info = {
                                "id": projects[0]["id"],
                                "name": projects[0]["name"],
                                "description": projects[0].get("description"),
                            }
                    except Exception:
                        pass  # Ignore errors fetching project
                
                if assigned_user_id:
                    try:
                        user_query = '''
                            SELECT id, email, "firstName", "lastName", "employeeId"
                            FROM users WHERE id = $1
                        '''
                        users = await DBHelper.query_raw(user_query, assigned_user_id)
                        if users:
                            assigned_user_info = {
                                "id": users[0]["id"],
                                "email": users[0]["email"],
                                "firstName": users[0].get("firstName"),
                                "lastName": users[0].get("lastName"),
                                "employeeId": users[0].get("employeeId"),
                            }
                    except Exception:
                        pass  # Ignore errors fetching user
                
                if department_id:
                    try:
                        dept_query = 'SELECT id, name, code FROM departments WHERE id = $1'
                        departments = await DBHelper.query_raw(dept_query, department_id)
                        if departments:
                            department_info = {
                                "id": departments[0]["id"],
                                "name": departments[0]["name"],
                                "code": departments[0].get("code"),
                            }
                    except Exception:
                        pass  # Ignore errors fetching department
                
                # Create a formatted ticket from the recurring ticket configuration
                formatted_recurring = {
                    "id": rt["id"],
                    "ticketId": None,  # Recurring tickets don't have a ticket_id
                    "title": template_data.get("title", "Recurring Ticket"),
                    "description": template_data.get("description", ""),
                    "employeeId": template_data.get("employeeId"),
                    "employeeName": template_data.get("employeeName"),
                    "site": template_data.get("site"),
                    "severity": template_data.get("severity", "P4"),
                    "status": "RECURRING",  # Special status for recurring tickets
                    "ticketState": "OPEN",
                    "assignedUserId": assigned_user_id,
                    "assignedTeamId": template_data.get("assignedTeamId"),
                    "departmentId": department_id,
                    "projectId": project_id,
                    "createdById": rt.get("created_by_id"),
                    "currentAssignee": assigned_user_id,
                    "ownerApprovalPending": False,
                    "createdAt": to_ist_iso(rt.get("created_at")),
                    "updatedAt": to_ist_iso(rt.get("updated_at")),
                    "isRecurring": True,  # Flag to identify recurring ticket configurations
                    "recurringTicketId": rt["id"],
                    "recurrenceType": rt.get("recurrence_type"),
                    "recurrenceInterval": rt.get("interval_value"),
                    "nextRunAt": to_ist_iso(rt.get("next_run_at")),
                    "occurrenceCount": rt.get("occurrence_count", 0),
                    "recurringStatus": rt.get("recurring_status"),
                }
                
                # Add assigned user info
                if assigned_user_info:
                    formatted_recurring["assignedUser"] = assigned_user_info
                
                # Add project info
                if project_info:
                    formatted_recurring["project"] = project_info
                
                # Add department info
                if department_info:
                    formatted_recurring["department"] = department_info
                
                formatted_tickets.append(formatted_recurring)
        except Exception as e:
            logger.warning(f"Error fetching recurring tickets for created-by-me: {str(e)}", exc_info=True)
            # Don't fail the entire request if recurring tickets can't be fetched
        
        return {"tickets": formatted_tickets}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting tickets created by user: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get tickets created by user: {str(e)}"
        )


@router.get("/created-on-behalf-of")
async def get_tickets_created_on_behalf_of(
    current_user: dict = Depends(get_current_user),
    projectId: Optional[str] = Query(None, description="Filter by project ID")
):
    """
    Get all tickets created BY the current user ON BEHALF OF others.
    Filter: createdById = current_user AND created_on_behalf_of_id != current_user
    """
    try:
        user_id = current_user.get("id")
        if not user_id:
            raise HTTPException(
                status_code=http_status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated"
            )
        
        # Build query to get tickets created BY the user ON BEHALF OF others
        where_conditions = [f't."createdById" = $1', f't."created_on_behalf_of_id" IS NOT NULL', f't."created_on_behalf_of_id" != $1']
        params = [user_id]
        param_idx = 2
        
        # Filter by project if specified
        if projectId:
            where_conditions.append(f't."project_id" = ${param_idx}')
            params.append(projectId)
            param_idx += 1
        
        where_clause = " AND ".join(where_conditions)
        
        query = f'''
            SELECT 
                t.id, t."ticket_id", t.title, t.description,
                t."employeeId", t."employeeName", t.site, t.severity,
                t.status, t."ticketState",
                t."assigned_user_id", t."assigned_team_id", t."department_id", t."project_id",
                t."createdById", t."created_on_behalf_of_id", t."current_assignee",
                t."ownerApprovalPending", t."createdAt", t."updatedAt",
                -- Users
                au.id as assigned_user_id, au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name, au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                cb.id as created_by_id, cb.email as created_by_email,
                cb."firstName" as created_by_first_name, cb."lastName" as created_by_last_name,
                cob.id as created_on_behalf_of_id, cob.email as created_on_behalf_of_email,
                cob."firstName" as created_on_behalf_of_first_name, cob."lastName" as created_on_behalf_of_last_name,
                -- Dept & Project
                d.id as department_id, d.name as department_name, d.code as department_code,
                p.id as project_id, p.name as project_name, p.description as project_description
            FROM tickets t
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users cob ON t."created_on_behalf_of_id" = cob.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN projects p ON t."project_id" = p.id
            WHERE {where_clause}
            ORDER BY t."createdAt" DESC
        '''
        
        tickets = await DBHelper.query_raw(query, *params)
        formatted_tickets = []
        for ticket in tickets:
            formatted_ticket = {
                "id": ticket["id"],
                "ticketId": ticket.get("ticket_id"),
                "title": ticket["title"],
                "description": ticket.get("description"),
                "employeeId": ticket.get("employeeId"),
                "employeeName": ticket.get("employeeName"),
                "site": ticket.get("site"),
                "severity": ticket.get("severity"),
                "status": ticket.get("status"),
                "ticketState": ticket.get("ticketState"),
                "assignedUserId": ticket.get("assigned_user_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "departmentId": ticket.get("department_id"),
                "projectId": ticket.get("project_id"),
                "createdById": ticket.get("createdById"),
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "currentAssignee": ticket.get("current_assignee"),
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
            }
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket.get("assigned_user_id"),
                    "email": ticket.get("assigned_user_email"),
                    "firstName": ticket.get("assigned_user_first_name"),
                    "lastName": ticket.get("assigned_user_last_name"),
                    "employeeId": ticket.get("assigned_user_employee_id"),
                }
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket.get("created_by_id"),
                    "email": ticket.get("created_by_email"),
                    "firstName": ticket.get("created_by_first_name"),
                    "lastName": ticket.get("created_by_last_name"),
                }
            if ticket.get("created_on_behalf_of_id"):
                formatted_ticket["createdOnBehalfOf"] = {
                    "id": ticket.get("created_on_behalf_of_id"),
                    "email": ticket.get("created_on_behalf_of_email"),
                    "firstName": ticket.get("created_on_behalf_of_first_name"),
                    "lastName": ticket.get("created_on_behalf_of_last_name"),
                }
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket.get("department_id"),
                    "name": ticket.get("department_name"),
                    "code": ticket.get("department_code"),
                }
            if ticket.get("project_id"):
                formatted_ticket["project"] = {
                    "id": ticket.get("project_id"),
                    "name": ticket.get("project_name"),
                    "description": ticket.get("project_description"),
                }
            formatted_tickets.append(formatted_ticket)
        return {"tickets": formatted_tickets}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting tickets created on behalf of: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get tickets created on behalf of"
        )


@router.get("/owned-by-me")
async def get_tickets_owned_by_me(
    current_user: dict = Depends(get_current_user),
    projectId: Optional[str] = Query(None, description="Filter by project ID")
):
    """
    Get all tickets owned by the current user via ticket_owners table.
    This includes tickets where the user is one of the owners (supports multi-owner tickets).
    """
    try:
        user_id = current_user.get("id")
        if not user_id:
            raise HTTPException(
                status_code=http_status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated"
            )
        
        where_conditions = [f'to2.user_id = $1']
        params = [user_id]
        param_idx = 2
        
        if projectId:
            where_conditions.append(f't."project_id" = ${param_idx}')
            params.append(projectId)
            param_idx += 1
        
        where_clause = " AND ".join(where_conditions)
        
        query = f'''
            SELECT 
                t.id, t."ticket_id", t.title, t.description,
                t."employeeId", t."employeeName", t.site, t.severity,
                t.status, t."ticketState",
                t."assigned_user_id", t."assigned_team_id", t."department_id", t."project_id",
                t."createdById", t."created_on_behalf_of_id", t."current_assignee",
                t."ownerApprovalPending", t."createdAt", t."updatedAt",
                to2.is_primary as is_primary_owner,
                -- Users
                au.id as assigned_user_id, au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name, au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                cb.id as created_by_id, cb.email as created_by_email,
                cb."firstName" as created_by_first_name, cb."lastName" as created_by_last_name,
                cob.id as created_on_behalf_of_id, cob.email as created_on_behalf_of_email,
                cob."firstName" as created_on_behalf_of_first_name, cob."lastName" as created_on_behalf_of_last_name,
                -- Dept & Project
                d.id as department_id, d.name as department_name, d.code as department_code,
                p.id as project_id, p.name as project_name, p.description as project_description
            FROM tickets t
            INNER JOIN ticket_owners to2 ON t.id = to2.ticket_id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users cob ON t."created_on_behalf_of_id" = cob.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN projects p ON t."project_id" = p.id
            WHERE {where_clause}
            ORDER BY t."createdAt" DESC
        '''
        
        tickets = await DBHelper.query_raw(query, *params)
        formatted_tickets = []
        for ticket in tickets:
            formatted_ticket = {
                "id": ticket["id"],
                "ticketId": ticket.get("ticket_id"),
                "title": ticket["title"],
                "description": ticket.get("description"),
                "employeeId": ticket.get("employeeId"),
                "employeeName": ticket.get("employeeName"),
                "site": ticket.get("site"),
                "severity": ticket.get("severity"),
                "status": ticket.get("status"),
                "ticketState": ticket.get("ticketState"),
                "assignedUserId": ticket.get("assigned_user_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "departmentId": ticket.get("department_id"),
                "projectId": ticket.get("project_id"),
                "createdById": ticket.get("createdById"),
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "currentAssignee": ticket.get("current_assignee"),
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "isPrimaryOwner": ticket.get("is_primary_owner", False),
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
            }
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket.get("assigned_user_id"),
                    "email": ticket.get("assigned_user_email"),
                    "firstName": ticket.get("assigned_user_first_name"),
                    "lastName": ticket.get("assigned_user_last_name"),
                    "employeeId": ticket.get("assigned_user_employee_id"),
                }
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket.get("created_by_id"),
                    "email": ticket.get("created_by_email"),
                    "firstName": ticket.get("created_by_first_name"),
                    "lastName": ticket.get("created_by_last_name"),
                }
            if ticket.get("created_on_behalf_of_id"):
                formatted_ticket["createdOnBehalfOf"] = {
                    "id": ticket.get("created_on_behalf_of_id"),
                    "email": ticket.get("created_on_behalf_of_email"),
                    "firstName": ticket.get("created_on_behalf_of_first_name"),
                    "lastName": ticket.get("created_on_behalf_of_last_name"),
                }
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket.get("department_id"),
                    "name": ticket.get("department_name"),
                    "code": ticket.get("department_code"),
                }
            if ticket.get("project_id"):
                formatted_ticket["project"] = {
                    "id": ticket.get("project_id"),
                    "name": ticket.get("project_name"),
                    "description": ticket.get("project_description"),
                }
            formatted_tickets.append(formatted_ticket)
        return {"tickets": formatted_tickets}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting tickets owned by me: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get tickets owned by me"
        )


@router.get("")
async def get_tickets(
    request: Request,
    severity: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    ownerId: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    projectId: Optional[str] = Query(None),
    departmentId: Optional[str] = Query(None),
    assignedUserId: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user)
):
    """
    Get all tickets with optional filters - READ-ONLY operation using GET method.
    Enforces strict project-scoped visibility.
    Returns 200 for CEO/Admin/Manager roles with proper access.
    Returns 401 if unauthenticated, 403 if unauthorized.
    """
    try:
        user_id = current_user.get("id")
        is_user_ceo = await is_ceo(current_user)
        
        # Get visible ticket IDs using policy engine
        visible_ticket_ids = await get_visible_ticket_ids(current_user, projectId)
        
        # Build WHERE clause
        where_conditions = []
        params = []
        param_idx = 1
        
        # Strict visibility: Only tickets user can view
        # Store user_id parameter index for use in project_id check (for non-CEO users)
        user_id_param_idx = None
        
        if is_user_ceo:
            # CEO sees all tickets (or filtered by projectId)
            if projectId:
                where_conditions.append(f't."project_id" = ${param_idx}')
                params.append(projectId)
                param_idx += 1
            # Otherwise, no project filter for CEO (all tickets, including those without project_id)
            # CEO can see tickets even without project_id
        else:
            # For non-CEO: Only show tickets assigned to them (assigned_user_id or current_assignee)
            # CRITICAL: Exclude tickets that the user has forwarded to someone else
            # Forwarded tickets should only appear in the "Forwarded" column
            # This ensures regular users only see tickets assigned to them on the board
            # Store the user_id parameter index for use in project_id check
            user_id_param_idx = param_idx
            where_conditions.append(f'''(
                (t."assigned_user_id" = ${param_idx} OR t."current_assignee" = ${param_idx})
                AND t.id NOT IN (
                    SELECT ticket_id FROM ticket_forward_history 
                    WHERE forwarded_by = ${param_idx}
                )
            )''')
            params.append(user_id)
            param_idx += 1
            
            # If projectId filter is provided, filter by it, but also allow tickets without project_id
            # This ensures recurring tickets (which might not have project_id) are still visible
            if projectId:
                where_conditions.append(f'(t."project_id" = ${param_idx} OR t."project_id" IS NULL)')
                params.append(projectId)
                param_idx += 1
        
        if severity:
            where_conditions.append(f't.severity = ${param_idx}')
            params.append(severity.upper())
            param_idx += 1
        
        if status:
            # Handle status values like "IN_PROGRESS" -> "IN_PROGRESS"
            status_value = status.upper().replace(" ", "_")
            where_conditions.append(f't.status = ${param_idx}')
            params.append(status_value)
            param_idx += 1
        
        if ownerId:
            where_conditions.append(f't."createdById" = ${param_idx}')
            params.append(ownerId)
            param_idx += 1
        
        if search:
            # Search in title, description, employeeName, taskOwner
            search_condition = f"""
                (t.title ILIKE ${param_idx} OR 
                 t.description ILIKE ${param_idx} OR 
                 t."employeeName" ILIKE ${param_idx} OR 
                 t."taskOwner" ILIKE ${param_idx})
            """
            where_conditions.append(search_condition)
            search_pattern = f"%{search}%"
            params.extend([search_pattern, search_pattern, search_pattern, search_pattern])
            param_idx += 4
        
        # CEO-specific filters: department and assigned user
        if is_user_ceo:
            if departmentId:
                where_conditions.append(f't."department_id" = ${param_idx}')
                params.append(departmentId)
                param_idx += 1
            
            if assignedUserId:
                where_conditions.append(f'(t."assigned_user_id" = ${param_idx} OR t."current_assignee" = ${param_idx})')
                params.append(assignedUserId)
                param_idx += 1
        
        # For non-CEO users: The assignee check above already ensures only tickets assigned to them are shown
        # We don't need an additional project_id check because:
        # 1. Tickets assigned to the user are visible regardless of project_id (for recurring tickets)
        # 2. The assignee check at line 460 already filters by assigned_user_id or current_assignee
        # So we don't add any additional conditions here - the assignee check is sufficient
        
        where_clause = " AND ".join(where_conditions) if where_conditions else "1=1"
        
        # Build query with joins for related data
        query = f"""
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
                t."project_id",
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
                -- Created on behalf of
                cob.id as created_on_behalf_of_id,
                cob.email as created_on_behalf_of_email,
                cob."firstName" as created_on_behalf_of_first_name,
                cob."lastName" as created_on_behalf_of_last_name,
                cob."employeeId" as created_on_behalf_of_employee_id,
                -- Assigned user
                au.id as assigned_user_id,
                au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name,
                au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                -- Current assignee
                ca.id as current_assignee_id,
                ca.email as current_assignee_email,
                ca."firstName" as current_assignee_first_name,
                ca."lastName" as current_assignee_last_name,
                ca."employeeId" as current_assignee_employee_id,
                -- Department
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                -- Team
                team.id as team_id,
                team.name as team_name
            FROM tickets t
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users cob ON t."created_on_behalf_of_id" = cob.id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users ca ON t."current_assignee" = ca.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN teams team ON t."assigned_team_id" = team.id
            WHERE {where_clause}
            ORDER BY t."createdAt" DESC
        """
        
        tickets = await DBHelper.query_raw(query, *params)
        
        # Format tickets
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
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "createdOn": to_ist_iso(ticket.get("created_on")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
                "createdById": ticket["createdById"],
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "projectId": ticket.get("project_id"),
                "departmentId": ticket.get("department_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "assignedUserId": ticket["assigned_user_id"],
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "currentAssigneeId": ticket.get("current_assignee"),
                "forwardMessage": ticket.get("forward_message"),
                "estimatedDays": ticket.get("estimated_days"),
                "autoDeadline": to_ist_iso(ticket.get("auto_deadline")),
                "isOverdue": ticket.get("is_overdue", False),
                "isReopened": ticket.get("is_reopened", False),
            }
            
            # Add created by user
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket["created_by_id"],
                    "email": ticket["created_by_email"],
                    "firstName": ticket["created_by_first_name"],
                    "lastName": ticket["created_by_last_name"],
                    "employeeId": ticket["created_by_employee_id"]
                }
            
            # Add created on behalf of
            if ticket.get("created_on_behalf_of_id"):
                formatted_ticket["createdOnBehalfOf"] = {
                    "id": ticket["created_on_behalf_of_id"],
                    "email": ticket["created_on_behalf_of_email"],
                    "firstName": ticket["created_on_behalf_of_first_name"],
                    "lastName": ticket["created_on_behalf_of_last_name"],
                    "employeeId": ticket["created_on_behalf_of_employee_id"]
                }
            
            # Add assigned user
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket["assigned_user_id"],
                    "email": ticket["assigned_user_email"],
                    "firstName": ticket["assigned_user_first_name"],
                    "lastName": ticket["assigned_user_last_name"],
                    "employeeId": ticket["assigned_user_employee_id"]
                }
            
            # Add current assignee
            if ticket.get("current_assignee_id"):
                formatted_ticket["currentAssignee"] = {
                    "id": ticket["current_assignee_id"],
                    "email": ticket["current_assignee_email"],
                    "firstName": ticket["current_assignee_first_name"],
                    "lastName": ticket["current_assignee_last_name"],
                    "employeeId": ticket["current_assignee_employee_id"]
                }
            
            # Add department
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket["department_id"],
                    "name": ticket["department_name"],
                    "code": ticket["department_code"]
                }
            
            # Add team
            if ticket.get("team_id"):
                formatted_ticket["assignedTeam"] = {
                    "id": ticket["team_id"],
                    "name": ticket["team_name"]
                }
            
            # Apply policy-based visibility filter (double-check for security)
            # For CEO, skip the check since they can see all tickets (performance optimization)
            if is_user_ceo:
                formatted_tickets.append(formatted_ticket)
            else:
                ticket_dict = {
                    "id": ticket["id"],
                    "project_id": ticket.get("project_id") or ticket.get("projectId"),
                    "assigned_user_id": ticket["assigned_user_id"],
                    "assignedUserId": ticket["assigned_user_id"],  # Also include camelCase for policy check
                    "current_assignee": ticket.get("current_assignee"),  # CRITICAL: Include current_assignee for forwarded tickets
                    "currentAssigneeId": ticket.get("current_assignee"),  # Also include camelCase for policy check
                    "createdById": ticket.get("createdById"),  # Include for policy check
                    "created_by_id": ticket.get("createdById"),  # Also include snake_case
                    "department_id": ticket.get("department_id"),  # Include for department-based visibility
                    "departmentId": ticket.get("department_id"),  # Also include camelCase
                }
                
                can_view = await can_view_ticket(current_user, ticket_dict)
                if can_view:
                    formatted_tickets.append(formatted_ticket)
                else:
                    # Log why ticket was filtered out for debugging
                    logger.debug(f"Ticket {ticket['id']} filtered out by policy check for user {user_id}: "
                               f"assigned_user_id={ticket.get('assigned_user_id')}, "
                               f"current_assignee={ticket.get('current_assignee')}, "
                               f"createdById={ticket.get('createdById')}, "
                               f"project_id={ticket.get('project_id')}")
        
        return {
            "tickets": formatted_tickets
        }
    except Exception as e:
        logger.error(f"Error getting tickets: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get tickets"
        )


@router.get("/user/{user_id}")
async def get_user_tickets(
    user_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get all tickets for a specific user (both created and assigned).
    Only accessible if the current user is the manager of the specified user."""
    try:
        # Verify that the current user is the manager of the specified user
        # or is the user themselves, or is CEO
        from app.utils.policy import is_ceo
        
        if not await is_ceo(current_user) and user_id != current_user["id"]:
            # Check if the specified user reports to the current user
            check_manager_query = """
                SELECT id FROM users
                WHERE id = $1 AND "managerId" = $2
            """
            manager_check = await DBHelper.query_raw(check_manager_query, user_id, current_user["id"])
            
            if not manager_check or len(manager_check) == 0:
                raise HTTPException(
                    status_code=http_status.HTTP_403_FORBIDDEN,
                    detail="You can only view tickets of users that report to you"
                )
        
        # Get all tickets for the user (created by them or assigned to them)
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
                -- Created on behalf of
                cob.id as created_on_behalf_of_id,
                cob.email as created_on_behalf_of_email,
                cob."firstName" as created_on_behalf_of_first_name,
                cob."lastName" as created_on_behalf_of_last_name,
                cob."employeeId" as created_on_behalf_of_employee_id,
                -- Assigned user
                au.id as assigned_user_id,
                au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name,
                au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                -- Current assignee
                ca.id as current_assignee_id,
                ca.email as current_assignee_email,
                ca."firstName" as current_assignee_first_name,
                ca."lastName" as current_assignee_last_name,
                ca."employeeId" as current_assignee_employee_id,
                -- Department
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                -- Team
                team.id as team_id,
                team.name as team_name
            FROM tickets t
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users cob ON t."created_on_behalf_of_id" = cob.id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users ca ON t."current_assignee" = ca.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN teams team ON t."assigned_team_id" = team.id
            WHERE (t."createdById" = $1 OR t."assigned_user_id" = $1 OR t."current_assignee" = $1)
            ORDER BY t."createdAt" DESC
        """
        
        tickets = await DBHelper.query_raw(query, user_id)
        
        # Format tickets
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
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "createdOn": to_ist_iso(ticket.get("created_on")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
                "createdById": ticket["createdById"],
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "departmentId": ticket.get("department_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "assignedUserId": ticket["assigned_user_id"],
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "currentAssigneeId": ticket.get("current_assignee"),
                "forwardMessage": ticket.get("forward_message"),
                "estimatedDays": ticket.get("estimated_days"),
                "autoDeadline": to_ist_iso(ticket.get("auto_deadline")),
                "isOverdue": ticket.get("is_overdue", False),
                "isReopened": ticket.get("is_reopened", False),
            }
            
            # Add created by user
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket["created_by_id"],
                    "email": ticket["created_by_email"],
                    "firstName": ticket["created_by_first_name"],
                    "lastName": ticket["created_by_last_name"],
                    "employeeId": ticket["created_by_employee_id"]
                }
            
            # Add created on behalf of
            if ticket.get("created_on_behalf_of_id"):
                formatted_ticket["createdOnBehalfOf"] = {
                    "id": ticket["created_on_behalf_of_id"],
                    "email": ticket["created_on_behalf_of_email"],
                    "firstName": ticket["created_on_behalf_of_first_name"],
                    "lastName": ticket["created_on_behalf_of_last_name"],
                    "employeeId": ticket["created_on_behalf_of_employee_id"]
                }
            
            # Add assigned user
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket["assigned_user_id"],
                    "email": ticket["assigned_user_email"],
                    "firstName": ticket["assigned_user_first_name"],
                    "lastName": ticket["assigned_user_last_name"],
                    "employeeId": ticket["assigned_user_employee_id"]
                }
            
            # Add current assignee
            if ticket.get("current_assignee_id"):
                formatted_ticket["currentAssignee"] = {
                    "id": ticket["current_assignee_id"],
                    "email": ticket["current_assignee_email"],
                    "firstName": ticket["current_assignee_first_name"],
                    "lastName": ticket["current_assignee_last_name"],
                    "employeeId": ticket["current_assignee_employee_id"]
                }
            
            # Add department
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket["department_id"],
                    "name": ticket["department_name"],
                    "code": ticket["department_code"]
                }
            
            # Add team
            if ticket.get("team_id"):
                formatted_ticket["assignedTeam"] = {
                    "id": ticket["team_id"],
                    "name": ticket["team_name"]
                }
            
            formatted_tickets.append(formatted_ticket)
        
        return {
            "tickets": formatted_tickets
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting user tickets: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get user tickets"
        )


@router.post("")
async def create_ticket(
    request: Request,
    ticket_data: TicketCreate,
    current_user: dict = Depends(get_current_user)
):
    """Create a new ticket
    
    CORE PRINCIPLE: Tickets are governed by Department and Assignment — NOT by Project access.
    Projects are optional context, never a permission wall.
    
    ENTERPRISE RULES:
    - Department - REQUIRED (mandatory for every ticket)
    - Employee ID (static) - REQUIRED
    - Employee Name (static) - REQUIRED
    - Site - REQUIRED
    - Severity - STRICT ENUM: P1, P2, P3, P4 only
    - Project - OPTIONAL (purely contextual)
    - Ticket Analysis - REQUIRED except for service requests
    """
    try:
        import uuid
        from datetime import datetime
        
        # PRIORITY AUTOMATION: Validate impact and urgency
        valid_impacts = ["SERVICE_DOWN", "MULTIPLE_USERS", "SINGLE_USER", "INFORMATIONAL"]
        valid_urgencies = ["IMMEDIATE", "HIGH", "NORMAL", "LOW"]
        
        impact_upper = ticket_data.impact.upper() if ticket_data.impact else "INFORMATIONAL"
        urgency_upper = ticket_data.urgency.upper() if ticket_data.urgency else "NORMAL"
        
        if impact_upper not in valid_impacts:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid impact: {ticket_data.impact}. Must be one of: {', '.join(valid_impacts)}"
            )
        
        if urgency_upper not in valid_urgencies:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid urgency: {ticket_data.urgency}. Must be one of: {', '.join(valid_urgencies)}"
            )
        
        # ENTERPRISE VALIDATION: Required fields
        if not ticket_data.employeeId or not ticket_data.employeeId.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Employee ID is required and cannot be empty"
            )
        if not ticket_data.employeeName or not ticket_data.employeeName.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Employee Name is required and cannot be empty"
            )
        if not ticket_data.site or not ticket_data.site.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Site is required and cannot be empty"
            )
        
        # CORE PRINCIPLE: Department is MANDATORY for every ticket
        if not ticket_data.departmentId or not ticket_data.departmentId.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Department is required. All tickets must belong to a department."
            )
        
        # Validate department exists and get department info for priority calculation
        dept_query = "SELECT id, name, code FROM departments WHERE id = $1"
        dept_result = await DBHelper.query_raw(dept_query, ticket_data.departmentId)
        if not dept_result or len(dept_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Invalid department. Department not found."
            )
        
        department_info = dept_result[0]
        ticket_id = str(uuid.uuid4())
        
        # PRIORITY AUTOMATION: Calculate severity using priority engine
        priority_context = build_priority_context({
            "departmentCode": department_info.get("code"),
            "title": ticket_data.title,
            "description": ticket_data.description,
            "isReopened": False,  # New ticket
            "projectId": ticket_data.projectId
        })
        
        priority_result = calculate_ticket_priority(
            impact=impact_upper,
            urgency=urgency_upper,
            context=priority_context
        )
        
        # Extract calculated priority values
        calculated_severity = priority_result["severity"]
        severity_source = priority_result["severity_source"]
        severity_reason = priority_result["severity_reason"]
        severity_score = priority_result["severity_score"]
        
        logger.info(
            f"Ticket priority calculated: severity={calculated_severity}, "
            f"source={severity_source}, score={severity_score}, "
            f"impact={impact_upper}, urgency={urgency_upper}"
        )
        
        # PROJECT_ID is OPTIONAL - no access checks required
        # Projects are purely contextual, never a permission wall
        
        # Insert ticket with priority automation fields
        insert_query = """
            INSERT INTO tickets (
                id, title, description, "employeeId", "employeeName", 
                site, severity, severity_source, severity_reason, severity_score,
                impact, urgency,
                "assigned_user_id", "assigned_team_id", 
                "department_id", "created_on_behalf_of_id", "project_id",
                "createdById", "taskOwner", "ticketState", status, "current_assignee", "createdAt", "updatedAt"
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)
            RETURNING id, title, "assigned_user_id", "current_assignee", severity, severity_source, severity_score
        """
        
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        task_owner = ticket_data.createdOnBehalfOfId or current_user["id"]
        
        # Set current_assignee to the assigned user
        current_assignee = ticket_data.assignedUserId
        
        # Convert empty string to None for optional foreign keys
        created_on_behalf_of_id = ticket_data.createdOnBehalfOfId if ticket_data.createdOnBehalfOfId and ticket_data.createdOnBehalfOfId.strip() else None
        assigned_team_id = ticket_data.assignedTeamId if ticket_data.assignedTeamId and ticket_data.assignedTeamId.strip() else None
        department_id = ticket_data.departmentId.strip()  # Department is mandatory, already validated
        project_id = ticket_data.projectId if ticket_data.projectId and ticket_data.projectId.strip() else None
        
        result = await DBHelper.query_raw(
            insert_query,
            ticket_id,
            ticket_data.title,
            ticket_data.description,
            ticket_data.employeeId.strip(),
            ticket_data.employeeName.strip(),
            ticket_data.site.strip(),
            calculated_severity,  # System-calculated severity
            severity_source,      # How it was calculated
            severity_reason,      # Explanation
            severity_score,       # Numeric score
            impact_upper,         # Impact level
            urgency_upper,        # Urgency level
            ticket_data.assignedUserId,
            assigned_team_id,
            department_id,
            created_on_behalf_of_id,
            project_id,
            current_user["id"],
            task_owner,
            "OPEN",
            "OPEN",  # Status defaults to OPEN as per requirements
            current_assignee,
            now,
            now
        )
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create ticket"
            )
        
        created_ticket = result[0]
        assigned_user_id = created_ticket.get("assigned_user_id")
        
        logger.info(
            f"Ticket created successfully: ticket_id={ticket_id}, "
            f"assigned_user_id={assigned_user_id}, title={created_ticket.get('title')}, "
            f"severity={created_ticket.get('severity')}, "
            f"severity_source={created_ticket.get('severity_source')}, "
            f"severity_score={created_ticket.get('severity_score')}"
        )
        
        # MULTI-OWNER SUPPORT: Assign ticket owners according to rules
        # Rule 1: created_by = logged-in user
        # Rule 2: if is_on_behalf is true: created_for = createdOnBehalfOfId
        #         else: created_for = created_by
        # Rule 3: if is_multi_owner is true: owners = ownerIds
        #         else: owners = [created_for]
        
        # Determine created_for (who the ticket is created for)
        created_for_user_id = created_on_behalf_of_id if created_on_behalf_of_id else current_user["id"]
        
        # Determine owners list
        if ticket_data.isMultiOwner and ticket_data.ownerIds:
            # Multi-owner mode: use provided owner IDs
            owner_ids = ticket_data.ownerIds
            
            # Validate all owner IDs exist
            if not owner_ids or len(owner_ids) == 0:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail="Owner list cannot be empty when multi-owner mode is enabled"
                )
            
            # Validate no duplicate owners
            if len(owner_ids) != len(set(owner_ids)):
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail="Duplicate owners are not allowed"
                )
            
            # Validate all owners exist
            placeholders = ",".join([f"${i+1}" for i in range(len(owner_ids))])
            validate_owners_query = f"SELECT id FROM users WHERE id IN ({placeholders})"
            valid_owners = await DBHelper.query_raw(validate_owners_query, *owner_ids)
            valid_owner_ids = {owner["id"] for owner in valid_owners}
            
            invalid_owners = [oid for oid in owner_ids if oid not in valid_owner_ids]
            if invalid_owners:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid owner IDs: {', '.join(invalid_owners)}"
                )
        else:
            # Single-owner mode: owner is created_for
            owner_ids = [created_for_user_id]
        
        # Insert owner records into ticket_owners table
        # First owner is always primary
        for idx, owner_id in enumerate(owner_ids):
            is_primary = (idx == 0)
            owner_insert_query = """
                INSERT INTO ticket_owners (ticket_id, user_id, is_primary, created_at)
                VALUES ($1, $2, $3, $4)
            """
            await DBHelper.query_raw(
                owner_insert_query,
                ticket_id,
                owner_id,
                is_primary,
                now
            )
        
        logger.info(
            f"Ticket owners assigned: ticket_id={ticket_id}, "
            f"owners={owner_ids}, multi_owner={ticket_data.isMultiOwner}, "
            f"created_for={created_for_user_id}"
        )
        
        # Log lifecycle event: Ticket Created
        await log_lifecycle_event(
            ticket_id=ticket_id,
            event_type=LifecycleEventType.TICKET_CREATED,
            user_id=current_user["id"],
            new_status="OPEN",
            new_assignee_id=assigned_user_id,
            new_department_id=department_id,
            new_priority=calculated_severity,
            metadata={
                "title": created_ticket.get("title"),
                "project_id": project_id,
                "assigned_user_id": assigned_user_id,
                "severity": calculated_severity,
                "severity_source": severity_source,
                "severity_score": severity_score,
                "severity_reason": severity_reason,
                "impact": impact_upper,
                "urgency": urgency_upper,
                "employee_id": ticket_data.employeeId,
                "employee_name": ticket_data.employeeName,
                "site": ticket_data.site,
                "assignee_email": assignee_email,
                "assignee_id": assigned_user_id
            }
        )
        
        # Get assignee email for metadata
        assignee_email = None
        if assigned_user_id:
            assignee_query = "SELECT email FROM users WHERE id = $1"
            assignee_result = await DBHelper.query_raw(assignee_query, assigned_user_id)
            if assignee_result and len(assignee_result) > 0:
                assignee_email = assignee_result[0].get("email")
        
        # Audit log ticket creation - CRITICAL: Must be stored in database
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_CREATED,
            ticket_id=ticket_id,
            ticket_title=created_ticket.get("title"),
            after={
                "title": created_ticket.get("title"),
                "project_id": project_id,
                "assigned_user_id": assigned_user_id,
                "severity": calculated_severity,
                "severity_source": severity_source,
                "severity_score": severity_score,
                "impact": impact_upper,
                "urgency": urgency_upper
            },
            metadata={
                "ticket_id": ticket_id
            }
        )
        
        # Send notification to assigned user (only one email for ticket creation)
        if assigned_user_id:
            try:
                ticket_title = created_ticket.get("title", ticket_data.title)
                logger.info(f"Sending notification for ticket creation: ticket_id={ticket_id}, assigned_user_id={assigned_user_id}, title={ticket_title}")
                
                # Get creator information for the email
                creator_query = """
                    SELECT "firstName", "lastName", email
                    FROM users
                    WHERE id = $1
                """
                creator_result = await DBHelper.query_raw(creator_query, current_user["id"])
                creator_name = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')}".strip()
                if creator_result and len(creator_result) > 0:
                    creator_name = f"{creator_result[0].get('firstName', '')} {creator_result[0].get('lastName', '')}".strip()
                
                # Notify about ticket creation (single email with all details)
                notification_id = await notify_ticket_created(
                    user_id=assigned_user_id,
                    ticket_id=ticket_id,
                    ticket_title=ticket_title,
                    assigned_by=creator_name
                )
                if notification_id:
                    logger.info(f"Ticket created notification sent: {notification_id}")
                else:
                    logger.warning(f"Ticket created notification returned None for user {assigned_user_id}")
            except Exception as notif_error:
                # Don't fail ticket creation if notification fails, but log it
                logger.error(f"Error sending notification for ticket {ticket_id}: {str(notif_error)}", exc_info=True)
        else:
            logger.warning(f"No assigned_user_id found for ticket {ticket_id}, skipping email notifications")
        
        return {"message": "Ticket created successfully", "ticket": {"id": ticket_id}}
        
    except HTTPException:
        raise
    except Exception as e:
        error_msg = str(e)
        logger.error(f"Error creating ticket: {error_msg}")
        logger.exception(e)  # Log full traceback
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create ticket: {error_msg}"
        )


# CRITICAL: This route must be defined BEFORE @router.get("/{ticket_id}") 
# to ensure FastAPI matches /search before the parameterized route
@router.get("/search")
async def search_tickets(
    q: str = Query(..., description="Search query"),
    current_user: dict = Depends(get_current_user)
):
    """
    Search tickets by query string.
    Searches in title, description, employee name, and ticket ID.
    """
    try:
        # Use the same logic as get_tickets but with search query
        visible_ticket_ids = await get_visible_ticket_ids(current_user)
        
        if not visible_ticket_ids and not await is_ceo(current_user):
            return {"tickets": []}
        
        # Build search query
        search_pattern = f"%{q}%"
        where_conditions = []
        params = []
        
        # Visibility filter
        if await is_ceo(current_user):
            # CEO sees all
            pass
        else:
            placeholders = ",".join([f"${len(params) + i + 1}" for i in range(len(visible_ticket_ids))])
            where_conditions.append(f"id IN ({placeholders})")
            params.extend(visible_ticket_ids)
        
        # Search conditions - adjust parameter indices based on existing params
        param_offset = len(params)
        search_condition = f"""
            (title ILIKE ${param_offset + 1} OR 
             description ILIKE ${param_offset + 2} OR 
             "employeeName" ILIKE ${param_offset + 3} OR 
             "ticket_id"::text ILIKE ${param_offset + 4})
        """
        where_conditions.append(search_condition)
        params.extend([search_pattern, search_pattern, search_pattern, search_pattern])
        
        where_clause = "WHERE " + " AND ".join(where_conditions) if where_conditions else ""
        
        # Use same query structure as get_tickets
        query = f"""
            SELECT 
                t.id, t."ticket_id", t.title, t.description, t."task_name",
                t."employeeId", t."employeeName", t.site, t.severity,
                t."responseTime", t.resolution, t."ticketState", t.status,
                t."taskOwner", t."ipAddress", t."ticketAnalysis",
                t."createdAt", t."created_on", t."updatedAt",
                t."createdById", t."created_on_behalf_of_id",
                t."department_id", t."assigned_team_id", t."assigned_user_id",
                t."ownerApprovalPending", t."current_assignee",
                t."forward_message", t."estimated_days", t."auto_deadline",
                t."is_overdue", t."is_reopened", t."original_assignee_approved",
                t."creator_approved", t."project_id",
                -- Created by user
                cb.id as created_by_id, cb.email as created_by_email,
                cb."firstName" as created_by_first_name, cb."lastName" as created_by_last_name,
                cb."employeeId" as created_by_employee_id,
                -- Created on behalf of
                cob.id as created_on_behalf_of_id, cob.email as created_on_behalf_of_email,
                cob."firstName" as created_on_behalf_of_first_name, cob."lastName" as created_on_behalf_of_last_name,
                cob."employeeId" as created_on_behalf_of_employee_id,
                -- Assigned user
                au.id as assigned_user_id, au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name, au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                -- Current assignee
                ca.id as current_assignee_id, ca.email as current_assignee_email,
                ca."firstName" as current_assignee_first_name, ca."lastName" as current_assignee_last_name,
                ca."employeeId" as current_assignee_employee_id,
                -- Department
                d.id as department_id, d.name as department_name, d.code as department_code,
                -- Team
                team.id as team_id, team.name as team_name
            FROM tickets t
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users cob ON t."created_on_behalf_of_id" = cob.id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users ca ON t."current_assignee" = ca.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN teams team ON t."assigned_team_id" = team.id
            {where_clause}
            ORDER BY t."createdAt" DESC
            LIMIT 50
        """
        
        tickets = await DBHelper.query_raw(query, *params)
        
        # Format tickets (same as get_tickets)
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
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "createdOn": to_ist_iso(ticket.get("created_on")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
                "createdById": ticket["createdById"],
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "departmentId": ticket.get("department_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "assignedUserId": ticket["assigned_user_id"],
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "currentAssigneeId": ticket.get("current_assignee"),
                "forwardMessage": ticket.get("forward_message"),
                "estimatedDays": ticket.get("estimated_days"),
                "autoDeadline": to_ist_iso(ticket.get("auto_deadline")),
                "isOverdue": ticket.get("is_overdue", False),
                "isReopened": ticket.get("is_reopened", False),
            }
            
            # Add related entities (same as get_tickets)
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket["created_by_id"],
                    "email": ticket["created_by_email"],
                    "firstName": ticket["created_by_first_name"],
                    "lastName": ticket["created_by_last_name"],
                    "employeeId": ticket["created_by_employee_id"]
                }
            
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket["assigned_user_id"],
                    "email": ticket["assigned_user_email"],
                    "firstName": ticket["assigned_user_first_name"],
                    "lastName": ticket["assigned_user_last_name"],
                    "employeeId": ticket["assigned_user_employee_id"]
                }
            
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket["department_id"],
                    "name": ticket["department_name"],
                    "code": ticket["department_code"]
                }
            
            # Apply visibility filter
            # CRITICAL: Include all fields needed for policy checks
            ticket_dict = {
                "id": ticket["id"],
                "project_id": ticket.get("project_id"),
                "assigned_user_id": ticket["assigned_user_id"],
                "assignedUserId": ticket["assigned_user_id"],
                "createdById": ticket.get("createdById"),
                "current_assignee": ticket.get("current_assignee"),
                "currentAssigneeId": ticket.get("current_assignee"),
                "department_id": ticket.get("department_id"),
                "departmentId": ticket.get("department_id"),
            }
            
            if await can_view_ticket(current_user, ticket_dict):
                formatted_tickets.append(formatted_ticket)
        
        return {"tickets": formatted_tickets}
        
    except Exception as e:
        logger.error(f"Error searching tickets: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to search tickets"
        )


# CRITICAL: This route must be defined BEFORE @router.get("/{ticket_id}") 
# to ensure FastAPI matches /forwarded-by-me before the parameterized route
@router.get("/forwarded-by-me")
async def get_tickets_forwarded_by_me(
    current_user: dict = Depends(get_current_user),
    projectId: Optional[str] = Query(None, description="Filter by project ID")
):
    """
    Get all tickets forwarded by the current user.
    These are tickets where the user forwarded them to someone else.
    """
    try:
        user_id = current_user.get("id")
        if not user_id:
            raise HTTPException(
                status_code=http_status.HTTP_401_UNAUTHORIZED,
                detail="User not authenticated"
            )
        
        # Get tickets where user forwarded them (from ticket_forward_history)
        # Use DISTINCT ON to get unique tickets ordered by most recent forward
        query = """
            SELECT DISTINCT ON (t.id)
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
                t."project_id",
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
                tfh.created_at as forward_created_at,
                -- Created by user
                cb.id as created_by_id,
                cb.email as created_by_email,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name,
                cb."employeeId" as created_by_employee_id,
                -- Assigned user (original assignee)
                au.id as assigned_user_id,
                au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name,
                au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                -- Current assignee
                ca.id as current_assignee_id,
                ca.email as current_assignee_email,
                ca."firstName" as current_assignee_first_name,
                ca."lastName" as current_assignee_last_name,
                ca."employeeId" as current_assignee_employee_id,
                -- Department
                d.id as department_id,
                d.name as department_name,
                d.code as department_code,
                -- Team
                team.id as team_id,
                team.name as team_name,
                -- Project
                p.id as project_table_id,
                p.name as project_name,
                p.description as project_description
            FROM tickets t
            INNER JOIN ticket_forward_history tfh ON t.id = tfh.ticket_id
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users ca ON t."current_assignee" = ca.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN teams team ON t."assigned_team_id" = team.id
            LEFT JOIN projects p ON t."project_id" = p.id
            WHERE tfh.forwarded_by = $1
        """
        
        params = [user_id]
        param_idx = 2
        
        # Filter by project if specified (using parameterized query for safety)
        if projectId:
            # Validate projectId is a valid UUID format to prevent SQL injection
            uuid_pattern = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', re.IGNORECASE)
            if not uuid_pattern.match(projectId):
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail="Invalid project ID format"
                )
            query += f' AND t."project_id" = ${param_idx}'
            params.append(projectId)
            param_idx += 1
        
        query += ' ORDER BY t.id, tfh.created_at DESC'
        
        tickets = await DBHelper.query_raw(query, *params)
        
        # Format tickets (similar to get_tickets)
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
                "createdAt": to_ist_iso(ticket.get("createdAt")),
                "createdOn": to_ist_iso(ticket.get("created_on")),
                "updatedAt": to_ist_iso(ticket.get("updatedAt")),
                "createdById": ticket["createdById"],
                "createdOnBehalfOfId": ticket.get("created_on_behalf_of_id"),
                "projectId": ticket.get("project_id"),
                "departmentId": ticket.get("department_id"),
                "assignedTeamId": ticket.get("assigned_team_id"),
                "assignedUserId": ticket["assigned_user_id"],
                "ownerApprovalPending": ticket.get("ownerApprovalPending", False),
                "currentAssigneeId": ticket.get("current_assignee"),
                "forwardMessage": ticket.get("forward_message"),
                "estimatedDays": ticket.get("estimated_days"),
                "autoDeadline": to_ist_iso(ticket.get("auto_deadline")),
                "isOverdue": ticket.get("is_overdue", False),
                "isReopened": ticket.get("is_reopened", False),
            }
            
            # Add user relations
            if ticket.get("created_by_id"):
                formatted_ticket["createdBy"] = {
                    "id": ticket["created_by_id"],
                    "email": ticket["created_by_email"],
                    "firstName": ticket["created_by_first_name"],
                    "lastName": ticket["created_by_last_name"],
                    "employeeId": ticket["created_by_employee_id"]
                }
            
            if ticket.get("assigned_user_id"):
                formatted_ticket["assignedUser"] = {
                    "id": ticket["assigned_user_id"],
                    "email": ticket["assigned_user_email"],
                    "firstName": ticket["assigned_user_first_name"],
                    "lastName": ticket["assigned_user_last_name"],
                    "employeeId": ticket["assigned_user_employee_id"]
                }
            
            if ticket.get("current_assignee_id"):
                formatted_ticket["currentAssignee"] = {
                    "id": ticket["current_assignee_id"],
                    "email": ticket["current_assignee_email"],
                    "firstName": ticket["current_assignee_first_name"],
                    "lastName": ticket["current_assignee_last_name"],
                    "employeeId": ticket["current_assignee_employee_id"]
                }
            
            if ticket.get("department_id"):
                formatted_ticket["department"] = {
                    "id": ticket["department_id"],
                    "name": ticket["department_name"],
                    "code": ticket["department_code"]
                }
            
            if ticket.get("team_id"):
                formatted_ticket["assignedTeam"] = {
                    "id": ticket["team_id"],
                    "name": ticket["team_name"]
                }
            
            if ticket.get("project_id"):
                formatted_ticket["project"] = {
                    "id": ticket["project_id"],
                    "name": ticket.get("project_name"),
                    "description": ticket.get("project_description")
                }
            
            formatted_tickets.append(formatted_ticket)
        
        return {"tickets": formatted_tickets}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting forwarded tickets: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get forwarded tickets"
        )


@router.get("/{ticket_id}")
async def get_ticket_by_id(
    ticket_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a ticket by ID (enforces strict project-scoped visibility via policy engine)"""
    try:
        logger.info(f"🎫 get_ticket_by_id called for ticket: {ticket_id}")
        logger.info(f"👤 Current user: {current_user.get('id')} ({current_user.get('email')})")
        logger.info(f"   User keys: {list(current_user.keys())}")
        
        # First get the ticket to check visibility
        # CRITICAL: Include all fields needed for policy checks (can_view_ticket)
        check_query = """
            SELECT 
                id, 
                "project_id", 
                "assigned_user_id", 
                "assigned_user_id" as "assignedUserId",
                "createdById",
                "current_assignee",
                "current_assignee" as "currentAssigneeId",
                "department_id",
                "department_id" as "departmentId"
            FROM tickets WHERE id = $1
        """
        logger.info(f"📊 Executing ticket check query for ID: {ticket_id}")
        ticket_check = await DBHelper.query_raw(check_query, ticket_id)
        logger.info(f"📊 Query returned {len(ticket_check) if ticket_check else 0} results")
        
        if not ticket_check or len(ticket_check) == 0:
            logger.warning(f"❌ Ticket not found: {ticket_id}")
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket_data = ticket_check[0]
        logger.info(f"📋 Ticket data retrieved:")
        logger.info(f"   Keys in ticket_data: {list(ticket_data.keys())}")
        logger.info(f"   Ticket creator: {ticket_data.get('createdById')} (type: {type(ticket_data.get('createdById'))})")
        logger.info(f"   User ID: {current_user.get('id')} (type: {type(current_user.get('id'))})")
        logger.info(f"   IDs match: {str(ticket_data.get('createdById')) == str(current_user.get('id'))}")
        
        # Use policy engine to check visibility
        logger.info(f"🔍 Calling can_view_ticket for user {current_user.get('id')} and ticket {ticket_id}")
        can_view = await can_view_ticket(current_user, ticket_data)
        logger.info(f"🔍 can_view_ticket returned: {can_view}")
        
        if not can_view:
            logger.error(f"❌ Access denied for user {current_user.get('id')} to ticket {ticket_id}")
            logger.error(f"   Ticket creator: {ticket_data.get('createdById')}")
            logger.error(f"   Assigned user: {ticket_data.get('assigned_user_id')}")
            logger.error(f"   Current assignee: {ticket_data.get('current_assignee')}")
            logger.error(f"   Department: {ticket_data.get('department_id')}")
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to view this ticket"
            )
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
                t."project_id",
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
                t."original_assignee_approved",
                t."creator_approved",
                -- Created by user
                cb.id as created_by_id,
                cb.email as created_by_email,
                cb."firstName" as created_by_first_name,
                cb."lastName" as created_by_last_name,
                cb."employeeId" as created_by_employee_id,
                -- Assigned user
                au.id as assigned_user_user_id,
                au.email as assigned_user_email,
                au."firstName" as assigned_user_first_name,
                au."lastName" as assigned_user_last_name,
                au."employeeId" as assigned_user_employee_id,
                -- Current assignee
                ca.id as current_assignee_user_id,
                ca.email as current_assignee_email,
                ca."firstName" as current_assignee_first_name,
                ca."lastName" as current_assignee_last_name,
                ca."employeeId" as current_assignee_employee_id,
                -- Department
                d.id as department_user_id,
                d.name as department_name,
                d.code as department_code,
                -- Team
                team.id as team_user_id,
                team.name as team_name,
                -- Project (use different alias to avoid conflict with t.project_id)
                p.id as project_table_id,
                p.name as project_name,
                p.description as project_description
            FROM tickets t
            LEFT JOIN users cb ON t."createdById" = cb.id
            LEFT JOIN users au ON t."assigned_user_id" = au.id
            LEFT JOIN users ca ON t."current_assignee" = ca.id
            LEFT JOIN departments d ON t."department_id" = d.id
            LEFT JOIN teams team ON t."assigned_team_id" = team.id
            LEFT JOIN projects p ON t."project_id" = p.id
            WHERE t.id = $1
        """
        
        result = await DBHelper.query_raw(query, ticket_id)
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = result[0]
        
        # Format ticket (similar to get_tickets)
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
            "projectId": ticket.get("project_id"),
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
            "originalAssigneeApproved": ticket.get("original_assignee_approved", False),
            "creatorApproved": ticket.get("creator_approved", False),
        }
        
        # Add user relations
        if ticket.get("created_by_id"):
            formatted_ticket["createdBy"] = {
                "id": ticket["created_by_id"],
                "email": ticket["created_by_email"],
                "firstName": ticket["created_by_first_name"],
                "lastName": ticket["created_by_last_name"],
                "employeeId": ticket["created_by_employee_id"]
            }
        
        if ticket.get("assigned_user_user_id"):
            formatted_ticket["assignedUser"] = {
                "id": ticket["assigned_user_user_id"],
                "email": ticket["assigned_user_email"],
                "firstName": ticket["assigned_user_first_name"],
                "lastName": ticket["assigned_user_last_name"],
                "employeeId": ticket["assigned_user_employee_id"]
            }
        
        if ticket.get("current_assignee_user_id"):
            formatted_ticket["currentAssignee"] = {
                "id": ticket["current_assignee_user_id"],
                "email": ticket["current_assignee_email"],
                "firstName": ticket["current_assignee_first_name"],
                "lastName": ticket["current_assignee_last_name"],
                "employeeId": ticket["current_assignee_employee_id"]
            }
        
        if ticket.get("department_id"):
            formatted_ticket["department"] = {
                "id": ticket["department_id"],
                "name": ticket["department_name"],
                "code": ticket["department_code"]
            }
        
        if ticket.get("team_user_id"):
            formatted_ticket["assignedTeam"] = {
                "id": ticket["team_user_id"],
                "name": ticket["team_name"]
            }
        
        # Use project_id from tickets table (t.project_id), not from join
        # The project details come from the join
        project_id = ticket.get("project_id")
        if project_id:
            formatted_ticket["project"] = {
                "id": project_id,
                "name": ticket.get("project_name"),
                "description": ticket.get("project_description")
            }
        
        # Fetch forward history for this ticket
        forward_history_query = """
            SELECT 
                tfh.id,
                tfh.ticket_id,
                tfh.forwarded_by,
                tfh.forwarded_to,
                tfh.message,
                tfh.created_at,
                fb.id as forwarded_by_user_id,
                fb."firstName" as forwarded_by_first_name,
                fb."lastName" as forwarded_by_last_name,
                fb.email as forwarded_by_email,
                ft.id as forwarded_to_user_id,
                ft."firstName" as forwarded_to_first_name,
                ft."lastName" as forwarded_to_last_name,
                ft.email as forwarded_to_email
            FROM ticket_forward_history tfh
            LEFT JOIN users fb ON tfh.forwarded_by = fb.id
            LEFT JOIN users ft ON tfh.forwarded_to = ft.id
            WHERE tfh.ticket_id = $1
            ORDER BY tfh.created_at DESC
        """
        forward_history_result = await DBHelper.query_raw(forward_history_query, ticket_id)
        
        if forward_history_result:
            formatted_ticket["forwardHistory"] = [
                {
                    "id": fh["id"],
                    "ticketId": fh["ticket_id"],
                    "forwardedBy": fh["forwarded_by"],
                    "forwardedTo": fh["forwarded_to"],
                    "message": fh.get("message"),
                    "createdAt": fh["created_at"].isoformat() if fh.get("created_at") else None,
                    "forwardedByUser": {
                        "id": fh["forwarded_by_user_id"],
                        "firstName": fh["forwarded_by_first_name"],
                        "lastName": fh["forwarded_by_last_name"],
                        "email": fh["forwarded_by_email"]
                    } if fh.get("forwarded_by_user_id") else None,
                    "forwardedToUser": {
                        "id": fh["forwarded_to_user_id"],
                        "firstName": fh["forwarded_to_first_name"],
                        "lastName": fh["forwarded_to_last_name"],
                        "email": fh["forwarded_to_email"]
                    } if fh.get("forwarded_to_user_id") else None,
                }
                for fh in forward_history_result
            ]
        else:
            formatted_ticket["forwardHistory"] = []
        
        # Fetch ticket owners from ticket_owners table
        owners_query = """
            SELECT 
                to2.user_id,
                to2.is_primary,
                to2.created_at,
                u.id as owner_user_id,
                u."firstName" as owner_first_name,
                u."lastName" as owner_last_name,
                u.email as owner_email,
                u."employeeId" as owner_employee_id
            FROM ticket_owners to2
            LEFT JOIN users u ON to2.user_id = u.id
            WHERE to2.ticket_id = $1
            ORDER BY to2.is_primary DESC, to2.created_at ASC
        """
        owners_result = await DBHelper.query_raw(owners_query, ticket_id)
        
        if owners_result:
            formatted_ticket["owners"] = [
                {
                    "userId": owner["user_id"],
                    "isPrimary": owner.get("is_primary", False),
                    "createdAt": owner["created_at"].isoformat() if owner.get("created_at") else None,
                    "user": {
                        "id": owner["owner_user_id"],
                        "firstName": owner["owner_first_name"],
                        "lastName": owner["owner_last_name"],
                        "email": owner["owner_email"],
                        "employeeId": owner["owner_employee_id"]
                    } if owner.get("owner_user_id") else None
                }
                for owner in owners_result
            ]
        else:
            formatted_ticket["owners"] = []
        
        # Fetch dependencies (blocked by tickets) - using the ticket_dependencies table
        try:
            dependencies_query = """
                SELECT 
                    t.id,
                    t."ticket_id",
                    t.title,
                    t.status
                FROM tickets t
                INNER JOIN "_TicketDependencies" td ON t.id = td."A"
                WHERE td."B" = $1
            """
            dependencies_result = await DBHelper.query_raw(dependencies_query, ticket_id)
            
            if dependencies_result:
                formatted_ticket["blockedBy"] = [
                    {
                        "id": dep["id"],
                        "ticketId": dep.get("ticket_id"),
                        "title": dep["title"],
                        "status": dep["status"]
                    }
                    for dep in dependencies_result
                ]
            else:
                formatted_ticket["blockedBy"] = []
        except Exception as dep_error:
            # Table might not exist yet, just set empty list
            logger.debug(f"Could not fetch dependencies (table may not exist): {str(dep_error)}")
            formatted_ticket["blockedBy"] = []
        
        return {"ticket": formatted_ticket}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting ticket: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get ticket"
        )


@router.get("/{ticket_id}/comments")
async def get_ticket_comments(
    ticket_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get all comments for a ticket"""
    try:
        # First verify ticket exists and user has access
        ticket_query = """
            SELECT id, "project_id", "current_assignee", "assigned_user_id", "createdById"
            FROM tickets
            WHERE id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        
        # More permissive check for comments - allow if user is assignee, creator, or has view access
        # Comments are less sensitive than full ticket data
        ticket_assignee = ticket.get("current_assignee") or ticket.get("assigned_user_id")
        ticket_creator = ticket.get("createdById")
        user_id = current_user.get("id")
        
        has_access = False
        if ticket_assignee == user_id or ticket_creator == user_id:
            has_access = True
        else:
            # Check if user has view access via policy
            from app.utils.policy import can_view_ticket
            has_access = await can_view_ticket(current_user, ticket)
        
        if not has_access:
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to view comments for this ticket"
            )
        
        # Fetch comments with user information
        comments_query = """
            SELECT 
                tc.id,
                tc.ticket_id,
                tc.comment_text,
                tc.action_type,
                tc.from_user_id,
                tc.to_user_id,
                tc.from_department,
                tc.to_department,
                tc.previous_status,
                tc.created_at,
                -- From user
                fu."firstName" as from_user_first_name,
                fu."lastName" as from_user_last_name,
                fu.email as from_user_email,
                -- To user
                tu."firstName" as to_user_first_name,
                tu."lastName" as to_user_last_name,
                tu.email as to_user_email
            FROM ticket_comments tc
            LEFT JOIN users fu ON tc.from_user_id = fu.id
            LEFT JOIN users tu ON tc.to_user_id = tu.id
            WHERE tc.ticket_id = $1
            ORDER BY tc.created_at ASC
        """
        
        comments_result = await DBHelper.query_raw(comments_query, ticket_id)
        
        # Format comments
        formatted_comments = []
        for comment in comments_result:
            formatted_comment = {
                "id": comment["id"],
                "ticketId": comment["ticket_id"],
                "commentText": comment["comment_text"],
                "actionType": comment["action_type"],
                "fromUserId": comment["from_user_id"],
                "toUserId": comment.get("to_user_id"),
                "fromDepartment": comment.get("from_department"),
                "toDepartment": comment.get("to_department"),
                "previousStatus": comment.get("previous_status"),
                "createdAt": comment["created_at"].isoformat() if comment.get("created_at") else None,
                "fromUser": {
                    "id": comment["from_user_id"],
                    "firstName": comment.get("from_user_first_name"),
                    "lastName": comment.get("from_user_last_name"),
                    "email": comment.get("from_user_email")
                } if comment.get("from_user_first_name") else None,
                "toUser": {
                    "id": comment["to_user_id"],
                    "firstName": comment.get("to_user_first_name"),
                    "lastName": comment.get("to_user_last_name"),
                    "email": comment.get("to_user_email")
                } if comment.get("to_user_id") and comment.get("to_user_first_name") else None
            }
            formatted_comments.append(formatted_comment)
        
        return {"comments": formatted_comments}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting ticket comments: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to get ticket comments"
        )


@router.patch("/{ticket_id}")
async def update_ticket(
    request: Request,
    ticket_id: str,
    ticket_data: TicketUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update a ticket (enforces permissions via policy engine)"""
    try:
        # Get current ticket with all fields needed for policy checks and priority recalculation
        current_ticket_query = """
            SELECT id, \"current_assignee\", title, \"assigned_user_id\", status, severity, 
                   \"ticketState\", \"project_id\", \"assigned_user_id\" as assignedUserId,
                   impact, urgency, severity_source, severity_score, severity_reason,
                   description, \"is_reopened\", \"department_id\"
            FROM tickets WHERE id = $1
        """
        current_ticket = await DBHelper.query_raw(current_ticket_query, ticket_id)
        
        if not current_ticket or len(current_ticket) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        old_ticket = current_ticket[0]
        
        # Check update permission using policy engine
        if not await can_update_ticket(current_user, old_ticket):
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to update this ticket"
            )
        
        # PRIORITY AUTOMATION: Validate impact/urgency if being changed
        recalculate_priority = False
        new_impact = None
        new_urgency = None
        
        if ticket_data.impact is not None:
            valid_impacts = ["SERVICE_DOWN", "MULTIPLE_USERS", "SINGLE_USER", "INFORMATIONAL"]
            impact_upper = ticket_data.impact.upper()
            if impact_upper not in valid_impacts:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid impact: {ticket_data.impact}. Must be one of: {', '.join(valid_impacts)}"
                )
            new_impact = impact_upper
            recalculate_priority = True
        
        if ticket_data.urgency is not None:
            valid_urgencies = ["IMMEDIATE", "HIGH", "NORMAL", "LOW"]
            urgency_upper = ticket_data.urgency.upper()
            if urgency_upper not in valid_urgencies:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid urgency: {ticket_data.urgency}. Must be one of: {', '.join(valid_urgencies)}"
                )
            new_urgency = urgency_upper
            recalculate_priority = True
        
        # DEPRECATED: Direct severity changes are no longer allowed (use manual override endpoint)
        # This maintains backward compatibility but warns about deprecation
        if ticket_data.severity:
            logger.warning(
                f"Direct severity update attempted on ticket {ticket_id} by user {current_user['id']}. "
                "This is deprecated - use /tickets/{ticket_id}/override-priority endpoint instead."
            )
            # Reject direct severity changes - must use manual override endpoint
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Direct severity updates are not allowed. Priority is auto-calculated from impact and urgency. "
                       "To manually override priority, use the priority override endpoint (requires authorization)."
            )
        
        # Check assignment permission if assignment is being changed
        # CORE PRINCIPLE: Project access is NOT checked for assignment
        # Assignment is based on role, not project membership
        # Tickets can be assigned to any valid system user
        if ticket_data.assignedUserId and ticket_data.assignedUserId != old_ticket.get("assigned_user_id"):
            # Validate target user exists (but don't check project membership)
            target_user_query = "SELECT id FROM users WHERE id = $1"
            target_user_result = await DBHelper.query_raw(target_user_query, ticket_data.assignedUserId)
            if not target_user_result or len(target_user_result) == 0:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail="Invalid assignee: Target user not found"
                )
            
            # Only check if user has permission to assign (Team Lead, Department Admin, CEO)
            # Project access is NOT required - can assign to any valid user
            if not await can_assign_ticket(current_user, old_ticket, ticket_data.assignedUserId):
                raise HTTPException(
                    status_code=http_status.HTTP_403_FORBIDDEN,
                    detail="Access denied: You do not have permission to assign this ticket. Only Team Leads, Department Admins, or CEO can assign tickets."
                )
        old_assignee = old_ticket.get("current_assignee")
        old_status = old_ticket.get("status")
        old_severity = old_ticket.get("severity")
        old_ticket_state = old_ticket.get("ticketState")
        ticket_title = old_ticket.get("title")
        
        # Build update query
        update_fields = []
        params = []
        param_idx = 1
        
        if ticket_data.title is not None:
            update_fields.append(f'title = ${param_idx}')
            params.append(ticket_data.title)
            param_idx += 1
        
        if ticket_data.description is not None:
            update_fields.append(f'description = ${param_idx}')
            params.append(ticket_data.description)
            param_idx += 1
        
        # PRIORITY AUTOMATION: Recalculate priority if impact or urgency changed
        if recalculate_priority:
            # Use current values or updated values
            current_impact = new_impact or old_ticket.get("impact", "INFORMATIONAL")
            current_urgency = new_urgency or old_ticket.get("urgency", "NORMAL")
            
            # Get department info for context
            dept_query = "SELECT code FROM departments WHERE id = $1"
            dept_result = await DBHelper.query_raw(dept_query, old_ticket.get("department_id"))
            dept_code = dept_result[0].get("code") if dept_result else None
            
            # Build priority context
            priority_context = build_priority_context({
                "departmentCode": dept_code,
                "title": ticket_data.title or old_ticket.get("title"),
                "description": ticket_data.description or old_ticket.get("description"),
                "isReopened": old_ticket.get("is_reopened", False),
                "projectId": old_ticket.get("project_id")
            })
            
            # Calculate new priority
            priority_result = calculate_ticket_priority(
                impact=current_impact,
                urgency=current_urgency,
                context=priority_context
            )
            
            # Update impact if changed
            if new_impact:
                update_fields.append(f'impact = ${param_idx}')
                params.append(new_impact)
                param_idx += 1
            
            # Update urgency if changed
            if new_urgency:
                update_fields.append(f'urgency = ${param_idx}')
                params.append(new_urgency)
                param_idx += 1
            
            # Update calculated priority fields
            update_fields.append(f'severity = ${param_idx}')
            params.append(priority_result["severity"])
            param_idx += 1
            
            update_fields.append(f'severity_source = ${param_idx}')
            params.append(priority_result["severity_source"])
            param_idx += 1
            
            update_fields.append(f'severity_reason = ${param_idx}')
            params.append(priority_result["severity_reason"])
            param_idx += 1
            
            update_fields.append(f'severity_score = ${param_idx}')
            params.append(priority_result["severity_score"])
            param_idx += 1
            
            logger.info(
                f"Priority recalculated for ticket {ticket_id}: "
                f"severity={priority_result['severity']}, score={priority_result['severity_score']}, "
                f"impact={current_impact}, urgency={current_urgency}"
            )
        
        if ticket_data.status is not None:
            update_fields.append(f'status = ${param_idx}')
            params.append(ticket_data.status.upper().replace(" ", "_"))
            param_idx += 1
        
        if ticket_data.assignedUserId is not None:
            update_fields.append(f'"assigned_user_id" = ${param_idx}')
            params.append(ticket_data.assignedUserId)
            param_idx += 1
        
        if ticket_data.currentAssigneeId is not None:
            update_fields.append(f'"current_assignee" = ${param_idx}')
            params.append(ticket_data.currentAssigneeId)
            param_idx += 1
        
        if ticket_data.assignedTeamId is not None:
            update_fields.append(f'"assigned_team_id" = ${param_idx}')
            params.append(ticket_data.assignedTeamId)
            param_idx += 1
        
        if ticket_data.departmentId is not None:
            update_fields.append(f'"department_id" = ${param_idx}')
            params.append(ticket_data.departmentId)
            param_idx += 1
        
        if ticket_data.forwardMessage is not None:
            update_fields.append(f'"forward_message" = ${param_idx}')
            params.append(ticket_data.forwardMessage)
            param_idx += 1
        
        if ticket_data.estimatedDays is not None:
            update_fields.append(f'"estimated_days" = ${param_idx}')
            params.append(ticket_data.estimatedDays)
            param_idx += 1
        
        if not update_fields:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="No fields to update"
            )
        
        # Add updated timestamp using IST
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        update_fields.append(f'"updatedAt" = ${param_idx}')
        params.append(now)
        param_idx += 1
        
        # Add ticket_id to params
        params.append(ticket_id)
        
        update_query = f"""
            UPDATE tickets
            SET {', '.join(update_fields)}
            WHERE id = ${param_idx}
            RETURNING id, title, "current_assignee", status, severity, "ticketState", 
                      severity_source, severity_score, impact, urgency
        """
        
        result = await DBHelper.query_raw(update_query, *params)
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        updated_ticket = result[0]
        new_assignee = updated_ticket.get("current_assignee")
        new_status = updated_ticket.get("status")
        new_severity = updated_ticket.get("severity")
        new_ticket_state = updated_ticket.get("ticketState")
        
        # Get the assigned_user_id to check if it changed
        assigned_user_query = "SELECT \"assigned_user_id\", \"department_id\" FROM tickets WHERE id = $1"
        assigned_user_result = await DBHelper.query_raw(assigned_user_query, ticket_id)
        new_assigned_user_id = assigned_user_result[0].get("assigned_user_id") if assigned_user_result else None
        old_assigned_user_id = old_ticket.get("assigned_user_id")
        
        # Log lifecycle events for changes
        # Status change
        if ticket_data.status and new_status != old_status:
            await log_lifecycle_event(
                ticket_id=ticket_id,
                event_type=LifecycleEventType.STATUS_CHANGED,
                user_id=current_user["id"],
                old_status=old_status,
                new_status=new_status,
                metadata={"ticket_title": ticket_title}
            )
        
        # Priority/Severity change (auto-calculated)
        if recalculate_priority and new_severity and new_severity != old_severity:
            await log_lifecycle_event(
                ticket_id=ticket_id,
                event_type=LifecycleEventType.PRIORITY_CHANGED,
                user_id=current_user["id"],
                old_priority=old_severity,
                new_priority=new_severity,
                reason="Priority recalculated due to impact/urgency change",
                metadata={
                    "ticket_title": ticket_title,
                    "old_impact": old_ticket.get("impact"),
                    "new_impact": new_impact,
                    "old_urgency": old_ticket.get("urgency"),
                    "new_urgency": new_urgency,
                    "severity_source": updated_ticket.get("severity_source"),
                    "severity_score": updated_ticket.get("severity_score")
                }
            )
        
        # Assignment change
        if ticket_data.currentAssigneeId and new_assignee != old_assignee:
            event_type = LifecycleEventType.TICKET_REASSIGNED if old_assignee else LifecycleEventType.TICKET_ASSIGNED
            await log_lifecycle_event(
                ticket_id=ticket_id,
                event_type=event_type,
                user_id=current_user["id"],
                old_assignee_id=old_assignee,
                new_assignee_id=new_assignee,
                metadata={"ticket_title": ticket_title}
            )
        
        # Send notifications for various changes
        # Only send allocation notification if:
        # 1. Assignee actually changed (not just set to the same value)
        # 2. Old assignee exists (not initial creation)
        # 3. It's a real reassignment (not just setting the same assignee again)
        should_notify_allocation = (
            ticket_data.currentAssigneeId and 
            new_assignee and 
            new_assignee != old_assignee and 
            old_assignee is not None and
            # Don't notify if assigned_user_id is the same and we're just updating current_assignee to match
            not (new_assigned_user_id == old_assigned_user_id == new_assignee and ticket_data.assignedUserId is None)
        )
        
        if should_notify_allocation:
            # Ticket allocated to new user (only if it's a reassignment, not initial creation)
            await notify_ticket_allocated(
                user_id=new_assignee,
                ticket_id=ticket_id,
                ticket_title=updated_ticket.get("title", ticket_title)
            )
        
        if ticket_data.status and new_status and new_status != old_status:
            # Status changed - notify assignee and owner
            notify_users = set()
            if new_assignee:
                notify_users.add(new_assignee)
            if old_assignee and old_assignee != new_assignee:
                notify_users.add(old_assignee)
            
            for user_id in notify_users:
                await notify_status_changed(
                    user_id=user_id,
                    ticket_id=ticket_id,
                    ticket_title=updated_ticket.get("title", ticket_title),
                    old_status=old_status,
                    new_status=new_status
                )
        
        if ticket_data.severity and new_severity and new_severity != old_severity:
            # ENTERPRISE AUDIT: Log severity change
            await log_ticket_event(
                request=request,
                current_user=current_user,
                action=AuditAction.TICKET_UPDATED,
                ticket_id=ticket_id,
                before={"severity": old_severity},
                after={"severity": new_severity},
                metadata={"field": "severity"}
            )
            
            # Check if severity escalated to P1 or P2
            if new_severity in ["P1", "P2"] and old_severity not in ["P1", "P2"]:
                # Severity escalated - notify assignee and owner
                notify_users = set()
                if new_assignee:
                    notify_users.add(new_assignee)
                if old_assignee:
                    notify_users.add(old_assignee)
                
                for user_id in notify_users:
                    await notify_severity_escalated(
                        user_id=user_id,
                        ticket_id=ticket_id,
                        ticket_title=updated_ticket.get("title", ticket_title),
                        old_severity=old_severity,
                        new_severity=new_severity
                    )
        
        if new_ticket_state == "CLOSE" and old_ticket_state == "OPEN":
            # Ticket closed - notify assignee
            if new_assignee:
                await notify_ticket_closed(
                    user_id=new_assignee,
                    ticket_id=ticket_id,
                    ticket_title=updated_ticket.get("title", ticket_title)
                )
        
        # ENTERPRISE AUDIT: Log assignment change (if changed) - CRITICAL: Must be stored
        if ticket_data.assignedUserId and new_assigned_user_id != old_assigned_user_id:
            # Get assignee email for metadata
            assignee_email = None
            if new_assigned_user_id:
                assignee_query = "SELECT email FROM users WHERE id = $1"
                assignee_result = await DBHelper.query_raw(assignee_query, new_assigned_user_id)
                if assignee_result and len(assignee_result) > 0:
                    assignee_email = assignee_result[0].get("email")
            
            await log_ticket_event(
                request=request,
                current_user=current_user,
                action=AuditAction.TICKET_ASSIGNED,
                ticket_id=ticket_id,
                before={"assigned_user_id": old_assigned_user_id},
                after={"assigned_user_id": new_assigned_user_id},
                metadata={
                    "field": "assigned_user_id",
                    "assignee_email": assignee_email,
                    "assignee_id": new_assigned_user_id
                }
            )
        
        # Log deadline change explicitly (if changed)
        if ticket_data.estimatedDays is not None:
            # Get current estimated_days to compare
            current_estimated_query = "SELECT estimated_days FROM tickets WHERE id = $1"
            current_estimated_result = await DBHelper.query_raw(current_estimated_query, ticket_id)
            old_estimated_days = current_estimated_result[0].get("estimated_days") if current_estimated_result else None
            
            if old_estimated_days != ticket_data.estimatedDays:
                await log_ticket_event(
                    request=request,
                    current_user=current_user,
                    action=AuditAction.TICKET_PRIORITY_CHANGED,
                    ticket_id=ticket_id,
                    before={"estimated_days": old_estimated_days},
                    after={"estimated_days": ticket_data.estimatedDays},
                    metadata={"field": "estimated_days"}
                )
        
        # Audit log ticket update (general changes)
        changes = {}
        before_state = {}
        after_state = {}
        
        if ticket_data.title and ticket_data.title != old_ticket.get("title"):
            before_state["title"] = old_ticket.get("title")
            after_state["title"] = ticket_data.title
        
        if ticket_data.status and new_status != old_status:
            before_state["status"] = old_status
            after_state["status"] = new_status
        
        # Note: severity, assignment, and deadline are logged separately above
        
        if before_state or after_state:  # Only log if there are changes
            await log_ticket_event(
                request=request,
                current_user=current_user,
                action=AuditAction.TICKET_UPDATED,
                ticket_id=ticket_id,
                before=before_state if before_state else None,
                after=after_state if after_state else None
            )
        
        return {"message": "Ticket updated successfully", "ticket": {"id": ticket_id}}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating ticket: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update ticket"
        )


@router.post("/{ticket_id}/final-approve")
async def final_approve_ticket(
    request: Request,
    ticket_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Final approval of a ticket by the owner.
    Moves ticket from IN_REVIEW to COMPLETED.
    Only the ticket owner (taskOwner) can approve final completion.
    """
    try:
        from app.services.ticket_workflow import can_finalize_ticket
        
        # Get current ticket
        ticket_query = """
            SELECT id, title, status, "taskOwner", "current_assignee", "assigned_user_id",
                   "ownerApprovalPending", resolution, "project_id", "assigned_user_id" as assignedUserId
            FROM tickets
            WHERE id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        
        # Check if user can finalize
        finalize_check = can_finalize_ticket(ticket, current_user["id"])
        if not finalize_check.get("allowed"):
            raise HTTPException(
                status_code=finalize_check.get("code", http_status.HTTP_403_FORBIDDEN),
                detail=finalize_check.get("reason", "Cannot finalize ticket")
            )
        
        # Resolution is optional - checking happens outside the app
        # If resolution is not satisfactory, creator can reopen the ticket
        
        # Update ticket to COMPLETED
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        update_query = """
            UPDATE tickets
            SET status = 'COMPLETED',
                "ownerApprovalPending" = false,
                "ticketState" = 'CLOSE',
                "updatedAt" = $1
            WHERE id = $2
            RETURNING id, status
        """
        result = await DBHelper.query_raw(update_query, now, ticket_id)
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        # Audit log final approval
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_STATUS_CHANGED,
            ticket_id=ticket_id,
            before={"status": ticket.get("status")},
            after={"status": "COMPLETED"},
            metadata={"action": "final_approval"}
        )
        
        # Send notification
        assignee_id = ticket.get("current_assignee") or ticket.get("assigned_user_id")
        if assignee_id:
            await notify_status_changed(
                user_id=assignee_id,
                ticket_id=ticket_id,
                ticket_title=ticket.get("title"),
                old_status=ticket.get("status"),
                new_status="COMPLETED"
            )
        
        return {
            "message": "Ticket finalized successfully",
            "ticket": {"id": ticket_id, "status": "COMPLETED"}
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error finalizing ticket: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to finalize ticket"
        )


@router.post("/{ticket_id}/approve-forwarded")
async def approve_forwarded_ticket(
    request: Request,
    ticket_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Approve a forwarded ticket that is in IN_REVIEW.
    Can be approved by:
    - Original assignee (the person who forwarded it)
    - Ticket creator
    Both must approve before ticket can be completed.
    """
    try:
        # Get current ticket with forward history
        ticket_query = """
            SELECT t.id, t.title, t.status, t."createdById", t."assigned_user_id",
                   t."original_assignee_approved", t."creator_approved",
                   tfh.forwarded_by, tfh.forwarded_to
            FROM tickets t
            LEFT JOIN (
                SELECT DISTINCT ON (ticket_id) ticket_id, forwarded_by, forwarded_to
                FROM ticket_forward_history
                ORDER BY ticket_id, created_at DESC
            ) tfh ON t.id = tfh.ticket_id
            WHERE t.id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        
        # Check if ticket is in IN_REVIEW
        if ticket.get("status") != "IN_REVIEW":
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Ticket must be in IN_REVIEW status to approve"
            )
        
        # Check if ticket was forwarded
        forwarded_by = ticket.get("forwarded_by")
        if not forwarded_by:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="This ticket was not forwarded. Use regular approval process."
            )
        
        user_id = current_user["id"]
        created_by_id = ticket.get("createdById")
        original_assignee_approved = ticket.get("original_assignee_approved", False)
        creator_approved = ticket.get("creator_approved", False)
        
        # Determine which approval to set
        approval_field = None
        if user_id == forwarded_by:
            # Original assignee approving
            if original_assignee_approved:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail="You have already approved this ticket"
                )
            approval_field = "original_assignee_approved"
        elif user_id == created_by_id:
            # Creator approving
            if creator_approved:
                raise HTTPException(
                    status_code=http_status.HTTP_400_BAD_REQUEST,
                    detail="You have already approved this ticket"
                )
            approval_field = "creator_approved"
        else:
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Only the original assignee or ticket creator can approve forwarded tickets"
            )
        
        # Update approval (use parameterized query with conditional field)
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        if approval_field == "original_assignee_approved":
            update_query = """
                UPDATE tickets
                SET "original_assignee_approved" = true,
                    "updatedAt" = $1
                WHERE id = $2
                RETURNING id, "original_assignee_approved", "creator_approved", status
            """
        else:
            update_query = """
                UPDATE tickets
                SET "creator_approved" = true,
                    "updatedAt" = $1
                WHERE id = $2
                RETURNING id, "original_assignee_approved", "creator_approved", status
            """
        result = await DBHelper.query_raw(update_query, now, ticket_id)
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        updated_ticket = result[0]
        new_original_approved = updated_ticket.get("original_assignee_approved", False)
        new_creator_approved = updated_ticket.get("creator_approved", False)
        
        # Check if both approvals are now complete
        both_approved = new_original_approved and new_creator_approved
        
        # Audit log approval
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_APPROVED,
            ticket_id=ticket_id,
            before={approval_field: False},
            after={approval_field: True},
            metadata={"action": "forwarded_ticket_approval", "both_approved": both_approved, "approval_field": approval_field}
        )
        
        return {
            "message": "Ticket approved successfully",
            "ticket": {
                "id": ticket_id,
                "originalAssigneeApproved": new_original_approved,
                "creatorApproved": new_creator_approved,
                "bothApproved": both_approved
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error approving forwarded ticket: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to approve forwarded ticket"
        )


@router.post("/{ticket_id}/reopen")
async def reopen_ticket(
    request: Request,
    ticket_id: str,
    reopen_data: TicketReopen,
    current_user: dict = Depends(get_current_user)
):
    """Reopen a ticket (enforces permissions via policy engine and requires comment)"""
    try:
        # Validate comment is provided and not empty
        if not reopen_data.comment or not reopen_data.comment.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Comment is required when reopening a ticket. Please explain why this ticket is being reopened."
            )
        
        # Get current ticket with priority fields
        ticket_query = """
            SELECT id, title, status, "current_assignee", "assigned_user_id", "is_reopened",
                   "project_id", "department_id", "assigned_user_id" as assignedUserId,
                   impact, urgency, severity, severity_source, severity_score, description
            FROM tickets
            WHERE id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        previous_status = ticket.get("status")
        previous_severity = ticket.get("severity")
        
        # Check update permission using policy engine
        if not await can_update_ticket(current_user, ticket):
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to reopen this ticket"
            )
        ticket_title = ticket.get("title")
        assigned_user_id = ticket.get("assigned_user_id")
        
        # PRIORITY AUTOMATION: Recalculate priority for reopened ticket
        # Reopened tickets get a priority boost
        current_impact = ticket.get("impact", "INFORMATIONAL")
        current_urgency = ticket.get("urgency", "NORMAL")
        
        # Get department info for context
        dept_query = "SELECT code FROM departments WHERE id = $1"
        dept_result = await DBHelper.query_raw(dept_query, ticket.get("department_id"))
        dept_code = dept_result[0].get("code") if dept_result else None
        
        # Build priority context with reopened flag
        priority_context = build_priority_context({
            "departmentCode": dept_code,
            "title": ticket.get("title"),
            "description": ticket.get("description"),
            "isReopened": True,  # Reopened tickets get priority boost
            "projectId": ticket.get("project_id")
        })
        
        # Calculate new priority
        priority_result = calculate_ticket_priority(
            impact=current_impact,
            urgency=current_urgency,
            context=priority_context
        )
        
        logger.info(
            f"Priority recalculated for reopened ticket {ticket_id}: "
            f"severity={priority_result['severity']} (was {previous_severity}), "
            f"score={priority_result['severity_score']}"
        )
        
        # Get user's department for comment
        user_dept_query = """
            SELECT d.name as department_name
            FROM users u
            LEFT JOIN departments d ON u."departmentId" = d.id
            WHERE u.id = $1
        """
        user_dept_result = await DBHelper.query_raw(user_dept_query, current_user["id"])
        from_department = user_dept_result[0].get("department_name") if user_dept_result and len(user_dept_result) > 0 else None
        
        # Update ticket to reopened status with recalculated priority
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        update_query = """
            UPDATE tickets
            SET status = 'REOPENED',
                "is_reopened" = true,
                "ticketState" = 'OPEN',
                severity = $1,
                severity_source = $2,
                severity_reason = $3,
                severity_score = $4,
                "updatedAt" = $5
            WHERE id = $6
            RETURNING id, title, "current_assignee", "assigned_user_id", severity, severity_source, severity_score
        """
        
        result = await DBHelper.query_raw(
            update_query,
            priority_result["severity"],
            priority_result["severity_source"],
            priority_result["severity_reason"],
            priority_result["severity_score"],
            now,
            ticket_id
        )
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        updated_ticket = result[0]
        current_assignee = updated_ticket.get("current_assignee") or assigned_user_id
        new_severity = updated_ticket.get("severity")
        
        # Log lifecycle event for reopening with priority change
        await log_lifecycle_event(
            ticket_id=ticket_id,
            event_type=LifecycleEventType.TICKET_REOPENED,
            user_id=current_user["id"],
            old_status=previous_status,
            new_status="REOPENED",
            old_priority=previous_severity,
            new_priority=new_severity,
            reason=f"Ticket reopened with priority recalculation: {priority_result['severity_reason']}",
            metadata={
                "ticket_title": ticket_title,
                "severity_source": updated_ticket.get("severity_source"),
                "severity_score": updated_ticket.get("severity_score"),
                "reopened_by": current_user["id"],
                "comment": reopen_data.comment.strip()
            }
        )
        
        # Save comment atomically with the reopen action
        comment_query = """
            INSERT INTO ticket_comments (id, ticket_id, comment_text, action_type, from_user_id, 
                                        to_user_id, from_department, previous_status, created_at)
            VALUES (gen_random_uuid(), $1, $2, 'REOPENED', $3, $4, $5, $6, $7)
        """
        await DBHelper.query_raw(
            comment_query,
            ticket_id,
            reopen_data.comment.strip(),
            current_user["id"],
            current_assignee,  # to_user_id (the assignee who will handle the reopened ticket)
            from_department,
            previous_status,
            now
        )
        
        # Audit log ticket reopen
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_REOPENED,
            ticket_id=ticket_id,
            before={"status": previous_status},
            after={"status": "REOPENED"},
            old_value=previous_status,
            new_value="REOPENED"
        )
        
        # Send notification to assigned user
        if current_assignee:
            await notify_ticket_reopened(
                user_id=current_assignee,
                ticket_id=ticket_id,
                ticket_title=updated_ticket.get("title", ticket_title)
            )
        
        return {"message": "Ticket reopened successfully", "ticket": {"id": ticket_id}}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error reopening ticket: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to reopen ticket"
        )


@router.post("/{ticket_id}/forward")
async def forward_ticket(
    request: Request,
    ticket_id: str,
    forward_data: TicketForward,
    current_user: dict = Depends(get_current_user)
):
    """Forward a ticket to another user/department
    
    CORE PRINCIPLE: Project membership MUST NOT be checked.
    Forwarding is based on department and assignment, not project access.
    
    Who can forward:
    - Current assignee (even normal team member)
    - Ticket creator
    - Team Lead
    - Department Admin
    - CEO / Super Admin
    """
    try:
        # Validate comment is provided and not empty
        if not forward_data.comment or not forward_data.comment.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Comment is required when forwarding a ticket. Please explain why the ticket is being forwarded and any instructions for the next owner."
            )
        
        # Get current ticket
        ticket_query = """
            SELECT id, title, "current_assignee", "assigned_user_id", "project_id", "department_id",
                   "createdById", "assigned_user_id" as assignedUserId
            FROM tickets
            WHERE id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        current_assignee_id = ticket.get("current_assignee")
        ticket_creator_id = ticket.get("createdById")
        old_department_id = ticket.get("department_id")
        
        # Allow forwarding if:
        # 1. User is the current assignee (can forward to anyone)
        # 2. User is the ticket creator (can forward to anyone)
        # 3. User is Team Lead / Department Admin / CEO (can forward to anyone)
        # CORE PRINCIPLE: Forwarding is NOT restricted by project membership or hierarchy
        can_forward = False
        
        if current_assignee_id == current_user["id"]:
            # Current assignee can forward to anyone (no restrictions)
            can_forward = True
        elif ticket_creator_id == current_user["id"]:
            # Ticket creator can forward to anyone (no restrictions)
            can_forward = True
        else:
            # Check if user is a manager/CEO (but don't restrict by project or hierarchy for forwarding)
            user_role = get_role_name(current_user)
            is_manager = user_role and user_role.lower() in ['manager', 'team_lead', 'department_admin']
            is_ceo_user = await is_ceo(current_user)
            
            if is_ceo_user or is_manager:
                # Managers and CEO can forward to anyone (no project or hierarchy restrictions)
                can_forward = True
        
        if not can_forward:
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to forward this ticket. Only the current assignee, ticket creator, or managers can forward tickets."
            )
        
        # Get target user's department
        target_user_query = """
            SELECT "department_id", "team_id"
            FROM users
            WHERE id = $1
        """
        target_user_result = await DBHelper.query_raw(target_user_query, forward_data.assigneeId)
        if not target_user_result or len(target_user_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Target user not found"
            )
        
        target_user = target_user_result[0]
        new_department_id = target_user.get("department_id")
        
        # Target Department is mandatory for forwarding
        if not new_department_id:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Cannot forward ticket: Target user must belong to a department"
            )
        ticket_title = ticket.get("title")
        old_assignee = ticket.get("current_assignee")
        
        # Get department names for comment
        from_dept_query = """
            SELECT d.name as department_name
            FROM users u
            LEFT JOIN departments d ON u."department_id" = d.id
            WHERE u.id = $1
        """
        from_dept_result = await DBHelper.query_raw(from_dept_query, current_user["id"])
        from_department = from_dept_result[0].get("department_name") if from_dept_result and len(from_dept_result) > 0 else None
        
        to_dept_query = """
            SELECT d.name as department_name
            FROM departments d
            WHERE d.id = $1
        """
        to_dept_result = await DBHelper.query_raw(to_dept_query, new_department_id)
        to_department = to_dept_result[0].get("department_name") if to_dept_result and len(to_dept_result) > 0 else None
        
        # Update ticket: change assignee, department, and set status to OPEN
        # SLA is paused during transfer (no auto_deadline update here)
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        update_query = """
            UPDATE tickets
            SET "current_assignee" = $1,
                "department_id" = $2,
                "forward_message" = $3,
                "estimated_days" = $4,
                status = 'OPEN',
                "updatedAt" = $5
            WHERE id = $6
            RETURNING id, title, "current_assignee", "department_id", status
        """
        
        result = await DBHelper.query_raw(
            update_query,
            forward_data.assigneeId,
            new_department_id,  # Update department on forward
            forward_data.comment.strip(),  # Use comment as forward message
            forward_data.estimatedDays,
            now,
            ticket_id
        )
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        updated_ticket = result[0]
        new_assignee = updated_ticket.get("current_assignee")
        
        # Save comment atomically with the forward action
        comment_query = """
            INSERT INTO ticket_comments (id, ticket_id, comment_text, action_type, from_user_id, 
                                        to_user_id, from_department, to_department, created_at)
            VALUES (gen_random_uuid(), $1, $2, 'FORWARDED', $3, $4, $5, $6, $7)
        """
        await DBHelper.query_raw(
            comment_query,
            ticket_id,
            forward_data.comment.strip(),
            current_user["id"],
            forward_data.assigneeId,
            from_department,
            to_department,
            now
        )
        
        # Log lifecycle event: Ticket Forwarded
        await log_lifecycle_event(
            ticket_id=ticket_id,
            event_type=LifecycleEventType.TICKET_FORWARDED,
            user_id=current_user["id"],
            old_status=ticket.get("status"),
            new_status="OPEN",
            old_assignee_id=old_assignee,
            new_assignee_id=new_assignee,
            old_department_id=old_department_id,
            new_department_id=new_department_id,
            reason=forward_data.comment.strip(),
            metadata={
                "from_department": from_department,
                "to_department": to_department,
                "estimated_days": forward_data.estimatedDays
            }
        )
        
        # Create forward history entry (keep for backward compatibility)
        history_query = """
            INSERT INTO ticket_forward_history (id, ticket_id, forwarded_by, forwarded_to, message, created_at)
            VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)
        """
        await DBHelper.query_raw(
            history_query,
            ticket_id,
            current_user["id"],
            forward_data.assigneeId,
            forward_data.comment.strip(),  # Use comment
            now  # Add created_at timestamp
        )
        
        # Get assignee email for metadata
        assignee_email = None
        if new_assignee:
            assignee_query = "SELECT email FROM users WHERE id = $1"
            assignee_result = await DBHelper.query_raw(assignee_query, new_assignee)
            if assignee_result and len(assignee_result) > 0:
                assignee_email = assignee_result[0].get("email")
        
        # Audit log ticket forward - CRITICAL: Must be stored in database
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_FORWARDED,
            ticket_id=ticket_id,
            ticket_title=ticket_title,
            before={"current_assignee": old_assignee, "department_id": old_department_id},
            after={"current_assignee": forward_data.assigneeId, "department_id": new_department_id},
            metadata={
                "comment": forward_data.comment,
                "estimated_days": forward_data.estimatedDays,
                "from_department": from_department,
                "to_department": to_department,
                "forwarded_to_email": assignee_email,
                "forwarded_to_id": new_assignee
            }
        )
        
        # Get forwarded_by name for notification
        forwarded_by_name = None
        if current_user.get("firstName") or current_user.get("lastName"):
            forwarded_by_name = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')}".strip()
            if not forwarded_by_name:
                forwarded_by_name = current_user.get("email", "System")
        else:
            forwarded_by_name = current_user.get("email", "System")
        
        # Send notification if assigned to a different user
        if new_assignee and new_assignee != old_assignee:
            await notify_ticket_forwarded(
                user_id=new_assignee,
                ticket_id=ticket_id,
                ticket_title=updated_ticket.get("title", ticket_title),
                forwarded_by=forwarded_by_name
            )
        
        return {"message": "Ticket forwarded successfully", "ticket": {"id": ticket_id, "status": updated_ticket.get("status")}}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error forwarding ticket: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to forward ticket"
        )


@router.post("/{ticket_id}/override-priority")
async def override_ticket_priority(
    request: Request,
    ticket_id: str,
    override_data: PriorityOverride,
    current_user: dict = Depends(get_current_user)
):
    """
    Manually override the auto-calculated priority (STRICTLY CONTROLLED).
    
    Authorization:
    - Current assignee of the ticket
    - Team Lead
    - Manager
    - Department Admin
    - CEO
    
    Requirements:
    - MUST provide a reason for override (mandatory)
    - Original severity score is preserved for audit
    - Override is logged in lifecycle events
    - All overrides are fully auditable
    """
    try:
        # Validate reason is provided and not empty
        if not override_data.reason or not override_data.reason.strip():
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="Reason is REQUIRED when overriding priority. Please explain why the auto-calculated priority is being changed."
            )
        
        # Validate severity
        valid_severities = ["P1", "P2", "P3", "P4"]
        new_severity = override_data.severity.upper()
        if new_severity not in valid_severities:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid severity: {override_data.severity}. Must be one of: {', '.join(valid_severities)}"
            )
        
        # Get current ticket
        ticket_query = """
            SELECT id, title, severity, severity_source, severity_score, severity_reason,
                   impact, urgency, "current_assignee", "assigned_user_id", "department_id"
            FROM tickets
            WHERE id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        old_severity = ticket.get("severity")
        old_source = ticket.get("severity_source")
        old_score = ticket.get("severity_score")
        old_reason = ticket.get("severity_reason")
        current_assignee_id = ticket.get("current_assignee")
        
        # Check if override is authorized
        user_role = get_role_name(current_user)
        is_authorized, auth_reason = validate_manual_override(
            user_role=user_role,
            current_assignee_id=current_assignee_id,
            user_id=current_user["id"],
            old_severity=old_severity,
            new_severity=new_severity
        )
        
        if not is_authorized:
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: {auth_reason}. Only authorized roles (Team Lead, Manager, Admin, CEO) or current assignee can override priority."
            )
        
        # Check if severity is actually changing
        if new_severity == old_severity:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail=f"Ticket is already at severity {new_severity}. No change needed."
            )
        
        # Update ticket with manual override
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        
        # Build comprehensive override reason
        override_reason = (
            f"Manual override by {user_role or 'user'} {current_user.get('firstName', '')} {current_user.get('lastName', '')} "
            f"(ID: {current_user['id']}). Reason: {override_data.reason.strip()}. "
            f"Original auto-calculated: {old_severity} (score: {old_score}, source: {old_source})"
        )
        
        update_query = """
            UPDATE tickets
            SET severity = $1,
                severity_source = 'MANUAL_OVERRIDE',
                severity_reason = $2,
                "updatedAt" = $3
            WHERE id = $4
            RETURNING id, title, severity, severity_source, severity_score
        """
        
        result = await DBHelper.query_raw(
            update_query,
            new_severity,
            override_reason,
            now,
            ticket_id
        )
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to update ticket priority"
            )
        
        updated_ticket = result[0]
        
        logger.warning(
            f"MANUAL PRIORITY OVERRIDE on ticket {ticket_id}: "
            f"{old_severity} (score: {old_score}, source: {old_source}) -> {new_severity} "
            f"by user {current_user['id']} ({user_role}). "
            f"Reason: {override_data.reason.strip()}"
        )
        
        # Log lifecycle event for manual override
        await log_lifecycle_event(
            ticket_id=ticket_id,
            event_type=LifecycleEventType.PRIORITY_CHANGED,
            user_id=current_user["id"],
            old_priority=old_severity,
            new_priority=new_severity,
            reason=override_reason,
            metadata={
                "ticket_title": ticket.get("title"),
                "override_type": "MANUAL_OVERRIDE",
                "old_severity_source": old_source,
                "old_severity_score": old_score,
                "old_severity_reason": old_reason,
                "user_role": user_role,
                "user_provided_reason": override_data.reason.strip(),
                "impact": ticket.get("impact"),
                "urgency": ticket.get("urgency")
            }
        )
        
        # Audit log the override
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_PRIORITY_CHANGED,
            ticket_id=ticket_id,
            before={"severity": old_severity, "severity_source": old_source, "severity_score": old_score},
            after={"severity": new_severity, "severity_source": "MANUAL_OVERRIDE"},
            metadata={
                "override_reason": override_data.reason.strip(),
                "user_role": user_role,
                "old_auto_calculated_severity": old_severity,
                "old_severity_score": old_score
            }
        )
        
        # Notify about severity escalation if P3/P4 -> P1/P2
        severity_levels = {"P4": 1, "P3": 2, "P2": 3, "P1": 4}
        if severity_levels.get(new_severity, 0) > severity_levels.get(old_severity, 0):
            # Severity was escalated - notify assignee
            if current_assignee_id:
                try:
                    await notify_severity_escalated(
                        user_id=current_assignee_id,
                        ticket_id=ticket_id,
                        ticket_title=ticket.get("title"),
                        old_severity=old_severity,
                        new_severity=new_severity
                    )
                except Exception as notif_error:
                    logger.error(f"Error sending severity escalation notification: {str(notif_error)}")
        
        return {
            "message": "Priority overridden successfully",
            "ticket": {
                "id": ticket_id,
                "severity": new_severity,
                "severitySource": "MANUAL_OVERRIDE",
                "previousSeverity": old_severity,
                "previousSource": old_source,
                "previousScore": old_score
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error overriding ticket priority: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to override ticket priority: {str(e)}"
        )


@router.patch("/{ticket_id}/status")
async def update_ticket_status(
    request: Request,
    ticket_id: str,
    status_data: TicketStatusUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update ticket status (enforces workflow rules and permissions)"""
    try:
        from app.services.ticket_workflow import evaluate_status_transition, are_dependencies_completed
        
        # Get current ticket info
        current_query = """
            SELECT id, status, title, "current_assignee", "assigned_user_id", 
                   "project_id", "assigned_user_id" as assignedUserId, resolution,
                   "original_assignee_approved", "creator_approved"
            FROM tickets
            WHERE id = $1
        """
        current_result = await DBHelper.query_raw(current_query, ticket_id)
        
        if not current_result or len(current_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        current_ticket = current_result[0]
        old_status = current_ticket.get("status")
        ticket_title = current_ticket.get("title")
        assignee_id = current_ticket.get("current_assignee") or current_ticket.get("assigned_user_id")
        
        # CRITICAL: Include current_assignee in ticket dict for permission check
        # This ensures forwarded tickets can be updated by the receiver
        ticket_dict_for_permission = {
            "id": current_ticket.get("id"),
            "project_id": current_ticket.get("project_id"),
            "assigned_user_id": current_ticket.get("assigned_user_id"),
            "current_assignee": current_ticket.get("current_assignee"),  # CRITICAL for forwarded tickets
        }
        
        # Check update permission using policy engine
        if not await can_update_ticket(current_user, ticket_dict_for_permission):
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to update this ticket"
            )
        
        # Validate status transition using workflow service
        new_status = status_data.status.upper().replace(" ", "_")
        
        # Resolution is optional - checking happens outside the app
        # If resolution is not satisfactory, creator can reopen the ticket
        
        # Evaluate status transition (includes dependency checks)
        transition_result = await evaluate_status_transition(
            snapshot=current_ticket,
            user_id=current_user["id"],
            next_status=new_status
        )
        
        if not transition_result.get("allowed"):
            raise HTTPException(
                status_code=transition_result.get("code", http_status.HTTP_400_BAD_REQUEST),
                detail=transition_result.get("reason", "Status transition not allowed")
            )
        
        # If moving to IN_REVIEW and ticket was forwarded, reset approval flags
        requires_dual_approval = transition_result.get("requiresDualApproval", False)
        status_value = status_data.status.upper().replace(" ", "_")
        
        from app.utils.timezone import get_ist_now, to_naive
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        if new_status == "IN_REVIEW" and requires_dual_approval:
            # Reset approval flags for forwarded tickets
            update_query = """
                UPDATE tickets
                SET status = $1,
                    "updatedAt" = $2,
                    "original_assignee_approved" = false,
                    "creator_approved" = false
                WHERE id = $3
                RETURNING id, status
            """
            result = await DBHelper.query_raw(update_query, status_value, now, ticket_id)
        else:
            update_query = """
                UPDATE tickets
                SET status = $1,
                    "updatedAt" = $2
                WHERE id = $3
                RETURNING id, status
            """
            result = await DBHelper.query_raw(update_query, status_value, now, ticket_id)
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        new_status = result[0].get("status")
        
        # Log lifecycle event: Status Changed
        await log_lifecycle_event(
            ticket_id=ticket_id,
            event_type=LifecycleEventType.STATUS_CHANGED,
            user_id=current_user["id"],
            old_status=old_status,
            new_status=new_status,
            metadata={
                "ticket_title": ticket_title,
                "requires_dual_approval": requires_dual_approval
            }
        )
        
        # Audit log status change
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_STATUS_CHANGED,
            ticket_id=ticket_id,
            before={"status": old_status},
            after={"status": new_status}
        )
        
        # Send notification if status changed
        if new_status != old_status and assignee_id:
            await notify_status_changed(
                user_id=assignee_id,
                ticket_id=ticket_id,
                ticket_title=ticket_title,
                old_status=old_status,
                new_status=new_status
            )
        
        return {"message": "Ticket status updated successfully", "ticket": {"id": ticket_id}}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating ticket status: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update ticket status"
        )


@router.post("/{ticket_id}/comment")
async def add_ticket_comment(
    ticket_id: str,
    comment_data: TicketComment,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Add a comment to a ticket
    
    CORE PRINCIPLE: Project access does NOT control ticket commenting.
    Any user who can view a ticket can comment on it.
    """
    try:
        # Get ticket info with fields needed for authorization
        # CRITICAL: Include all fields needed for policy checks (can_view_ticket)
        ticket_query = """
            SELECT id, title, "current_assignee", "assigned_user_id", "createdById", 
                   "project_id", "assigned_user_id" as "assignedUserId", "department_id",
                   status
            FROM tickets
            WHERE id = $1
        """
        ticket_result = await DBHelper.query_raw(ticket_query, ticket_id)
        
        if not ticket_result or len(ticket_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Ticket not found"
            )
        
        ticket = ticket_result[0]
        
        # Check if user can view the ticket (using policy engine)
        # Project access is NOT checked - commenting is based on ticket-level access
        if not await can_view_ticket(current_user, ticket):
            raise HTTPException(
                status_code=http_status.HTTP_403_FORBIDDEN,
                detail="Access denied: You do not have permission to comment on this ticket"
            )
        ticket_title = ticket.get("title")
        assignee_id = ticket.get("current_assignee") or ticket.get("assigned_user_id")
        creator_id = ticket.get("createdById")
        commenter_name = f"{current_user.get('firstName', '')} {current_user.get('lastName', '')}".strip()
        
        # Store comment in the database
        from app.utils.timezone import get_ist_now, to_naive
        now = to_naive(get_ist_now())
        
        comment_insert_query = """
            INSERT INTO ticket_comments (
                id, ticket_id, comment_text, action_type, from_user_id,
                to_user_id, created_at
            )
            VALUES (gen_random_uuid(), $1, $2, 'COMMENT_ADDED', $3, $4, $5)
            RETURNING id
        """
        comment_result = await DBHelper.query_raw(
            comment_insert_query,
            ticket_id,
            comment_data.comment,
            current_user["id"],
            assignee_id,
            now
        )
        comment_id = comment_result[0].get("id") if comment_result else None
        
        # Audit log the comment addition
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.TICKET_COMMENT_ADDED,
            ticket_id=ticket_id,
            after={
                "comment_id": comment_id,
                "comment_text": comment_data.comment[:100] + "..." if len(comment_data.comment) > 100 else comment_data.comment,
                "ticket_title": ticket_title,
                "ticket_status": ticket.get("status")
            },
            metadata={
                "commenter_name": commenter_name,
                "assignee_id": assignee_id,
                "creator_id": creator_id
            },
            fail_on_error=False  # Don't fail the operation if audit logging fails
        )
        
        # Send notification to assignee (if different from commenter)
        notify_users = set()
        if assignee_id and assignee_id != current_user["id"]:
            notify_users.add(assignee_id)
        if creator_id and creator_id != current_user["id"] and creator_id != assignee_id:
            notify_users.add(creator_id)
        
        # Notify all relevant users about the comment
        for user_id in notify_users:
            await notify_comment_added(
                user_id=user_id,
                ticket_id=ticket_id,
                ticket_title=ticket_title,
                commenter_name=commenter_name or current_user.get("email", "Someone")
            )
        
        return {
            "message": "Comment added successfully",
            "ticket": {"id": ticket_id},
            "comment": {"id": comment_id}
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error adding comment: {str(e)}")
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to add comment"
        )


# ============================================================
# RECURRING TICKETS ENDPOINTS
# ============================================================

class RecurringTicketCreate(BaseModel):
    # Ticket template data
    title: str
    description: Optional[str] = None
    employeeId: str
    employeeName: str
    site: str
    impact: str = "INFORMATIONAL"  # NEW: Impact level (replaces severity)
    urgency: str = "NORMAL"        # NEW: Urgency level (replaces severity)
    assignedUserId: str
    assignedTeamId: Optional[str] = None
    departmentId: Optional[str] = None
    createdOnBehalfOfId: Optional[str] = None
    projectId: Optional[str] = None
    
    # Recurrence configuration
    recurrenceType: str  # DAILY, WEEKLY, MONTHLY, CUSTOM
    intervalValue: int = 1  # Every X days/weeks/months
    startDate: str  # ISO format datetime
    endDate: Optional[str] = None  # ISO format datetime
    maxOccurrences: Optional[int] = None
    timeOfDay: Optional[str] = None  # HH:MM format
    customDaysOfWeek: Optional[List[int]] = None  # For WEEKLY: 0=Monday, 6=Sunday
    customDayOfMonth: Optional[int] = None  # FOR MONTHLY: 1-31


class RecurringTicketUpdate(BaseModel):
    recurrenceType: Optional[str] = None
    intervalValue: Optional[int] = None
    endDate: Optional[str] = None
    maxOccurrences: Optional[int] = None
    status: Optional[str] = None  # ACTIVE, PAUSED, STOPPED


@router.post("/recurring")
async def create_recurring_ticket_endpoint(
    request: Request,
    recurring_data: RecurringTicketCreate,
    current_user: dict = Depends(get_current_user)
):
    """Create a recurring ticket configuration"""
    try:
        from datetime import datetime
        from app.services.recurring_ticket_service import create_recurring_ticket
        from app.utils.timezone import parse_ist_datetime
        
        # Parse dates
        start_date = parse_ist_datetime(recurring_data.startDate)
        end_date = None
        if recurring_data.endDate:
            end_date = parse_ist_datetime(recurring_data.endDate)
        
        # Parse time_of_day if provided
        time_of_day = None
        if recurring_data.timeOfDay:
            from datetime import time as dt_time
            time_parts = recurring_data.timeOfDay.split(":")
            time_of_day = dt_time(int(time_parts[0]), int(time_parts[1]) if len(time_parts) > 1 else 0)
        
        # First, create a template ticket to store the template data
        # We'll use this as the template for all generated tickets
        template_ticket_data = {
            "title": recurring_data.title,
            "description": recurring_data.description,
            "employeeId": recurring_data.employeeId,
            "employeeName": recurring_data.employeeName,
            "site": recurring_data.site,
            "impact": recurring_data.impact,   # NEW: Use impact instead of severity
            "urgency": recurring_data.urgency, # NEW: Use urgency instead of severity
            "assignedUserId": recurring_data.assignedUserId,
            "assignedTeamId": recurring_data.assignedTeamId,
            "departmentId": recurring_data.departmentId,
            "createdOnBehalfOfId": recurring_data.createdOnBehalfOfId,
            "projectId": recurring_data.projectId,
            "taskOwner": recurring_data.createdOnBehalfOfId or current_user["id"],
        }
        
        # Create the recurring ticket configuration
        recurring_ticket_id = await create_recurring_ticket(
            ticket_template_data=template_ticket_data,
            recurrence_type=recurring_data.recurrenceType,
            interval_value=recurring_data.intervalValue,
            start_date=start_date,
            end_date=end_date,
            max_occurrences=recurring_data.maxOccurrences,
            created_by_id=current_user["id"],
            time_of_day=time_of_day,
            custom_days_of_week=recurring_data.customDaysOfWeek,
            custom_day_of_month=recurring_data.customDayOfMonth,
        )
        
        # Immediately generate the first ticket if start_date is in the past or now
        # This ensures assignees see the ticket right away instead of waiting for the scheduler
        from app.services.recurring_ticket_service import generate_ticket_from_template
        from app.utils.timezone import get_ist_now, to_ist
        
        now = get_ist_now()
        # Ensure start_date is timezone-aware for comparison
        start_date_aware = to_ist(start_date) if start_date else None
        
        # Check if we should generate the first ticket immediately
        # Generate if start_date is in the past or within the next minute (to account for small timing differences)
        if start_date_aware and start_date_aware <= now:
            try:
                # Get the recurring ticket we just created to generate the first instance immediately
                import json
                
                get_recurring_query = """
                    SELECT rt.*
                    FROM recurring_tickets rt
                    WHERE rt.id = $1
                """
                recurring_ticket_result = await DBHelper.query_raw(get_recurring_query, recurring_ticket_id)
                
                if recurring_ticket_result and len(recurring_ticket_result) > 0:
                    recurring_ticket = recurring_ticket_result[0]
                    template_data_json = recurring_ticket.get("template_data")
                    
                    if template_data_json:
                        # Parse template data
                        if isinstance(template_data_json, dict):
                            template_data = template_data_json
                        elif isinstance(template_data_json, str):
                            template_data = json.loads(template_data_json)
                        else:
                            template_data = None
                        
                        if template_data:
                            # Generate the first ticket immediately
                            ticket_id = await generate_ticket_from_template(recurring_ticket, template_data)
                            if ticket_id:
                                logger.info(f"✓ Immediately generated first ticket {ticket_id} from recurring ticket {recurring_ticket_id} for assignee {template_data.get('assignedUserId')}")
                            else:
                                logger.warning(f"Failed to generate first ticket for recurring ticket {recurring_ticket_id}")
                        else:
                            logger.warning(f"No valid template data found for immediate generation of recurring ticket {recurring_ticket_id}")
                    else:
                        logger.warning(f"No template_data found for recurring ticket {recurring_ticket_id}")
                else:
                    logger.warning(f"Could not find recurring ticket {recurring_ticket_id} for immediate generation")
            except Exception as e:
                # Don't fail the entire request if immediate generation fails
                # The scheduler will pick it up later
                logger.error(f"Error immediately generating first ticket for recurring ticket {recurring_ticket_id}: {str(e)}", exc_info=True)
        
        logger.info(f"Created recurring ticket: {recurring_ticket_id} by user {current_user['id']}")
        
        # Audit log recurring ticket creation - CRITICAL: Must be stored
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.RECURRING_TICKET_CREATED,
            ticket_id=recurring_ticket_id,
            ticket_title=recurring_data.title,
            after={
                "title": recurring_data.title,
                "frequency": recurring_data.frequency,
                "interval": recurring_data.interval,
                "status": "ACTIVE"
            },
            metadata={
                "recurring_ticket_id": recurring_ticket_id,
                "frequency": recurring_data.frequency,
                "interval": recurring_data.interval
            }
        )
        
        return {
            "id": recurring_ticket_id,
            "message": "Recurring ticket created successfully"
        }
        
    except Exception as e:
        logger.error(f"Error creating recurring ticket: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create recurring ticket: {str(e)}"
        )


@router.get("/recurring")
async def get_recurring_tickets(
    current_user: dict = Depends(get_current_user)
):
    """Get all recurring tickets created by the current user with full details"""
    try:
        query = """
            SELECT rt.*,
                   COUNT(t.id) as generated_ticket_count,
                   -- Created by user
                   cb.id as created_by_user_id,
                   cb.email as created_by_email,
                   cb."firstName" as created_by_first_name,
                   cb."lastName" as created_by_last_name,
                   cb."employeeId" as created_by_employee_id,
                   -- Extract IDs from template_data JSONB
                   rt.template_data->>'assignedUserId' as assigned_user_id_from_template,
                   rt.template_data->>'projectId' as project_id_from_template,
                   rt.template_data->>'departmentId' as department_id_from_template,
                   -- Assigned user (from template_data)
                   au.id as assigned_user_user_id,
                   au.email as assigned_user_email,
                   au."firstName" as assigned_user_first_name,
                   au."lastName" as assigned_user_last_name,
                   au."employeeId" as assigned_user_employee_id,
                   -- Project (from template_data)
                   p.id as project_table_id,
                   p.name as project_name,
                   p.description as project_description,
                   p.status as project_status,
                   -- Department (from template_data)
                   d.id as department_user_id,
                   d.name as department_name,
                   d.code as department_code
            FROM recurring_tickets rt
            LEFT JOIN tickets t ON t.recurring_ticket_id = rt.id
            LEFT JOIN users cb ON rt.created_by_id = cb.id
            LEFT JOIN users au ON au.id::text = rt.template_data->>'assignedUserId'
            LEFT JOIN projects p ON p.id::text = rt.template_data->>'projectId'
            LEFT JOIN departments d ON d.id::text = rt.template_data->>'departmentId'
            WHERE rt.created_by_id = $1
            GROUP BY rt.id, rt.ticket_template_id, rt.template_data, rt.recurrence_type, 
                     rt.interval_value, rt.start_date, rt.end_date, rt.max_occurrences,
                     rt.next_run_at, rt.last_run_at, rt.status, rt.created_by_id, 
                     rt.time_of_day, rt.custom_days_of_week, rt.custom_day_of_month,
                     rt.created_at, rt.updated_at, rt.occurrence_count,
                     cb.id, cb.email, cb."firstName", cb."lastName", cb."employeeId",
                     au.id, au.email, au."firstName", au."lastName", au."employeeId",
                     p.id, p.name, p.description, p.status,
                     d.id, d.name, d.code
            ORDER BY rt.created_at DESC
        """
        
        result = await DBHelper.query_raw(query, current_user["id"])
        
        # Format each recurring ticket with nested objects
        formatted_tickets = []
        for ticket in (result or []):
            # Extract template_data for additional fields if needed
            import json
            template_data = {}
            if ticket.get("template_data"):
                if isinstance(ticket["template_data"], dict):
                    template_data = ticket["template_data"]
                elif isinstance(ticket["template_data"], str):
                    try:
                        template_data = json.loads(ticket["template_data"])
                    except:
                        template_data = {}
            
            formatted_ticket = {
                "id": ticket["id"],
                "title": template_data.get("title", ticket.get("title", "Untitled")),
                "description": template_data.get("description", ticket.get("description")),
                "severity": template_data.get("severity", "MEDIUM"),
                "impact": template_data.get("impact", "INFORMATIONAL"),
                "urgency": template_data.get("urgency", "NORMAL"),
                "recurrence_type": ticket["recurrence_type"],
                "recurrenceType": ticket["recurrence_type"],
                "interval_value": ticket.get("interval_value", 1),
                "recurrenceInterval": ticket.get("interval_value", 1),
                "custom_days_of_week": ticket.get("custom_days_of_week", []),
                "recurrenceDaysOfWeek": ticket.get("custom_days_of_week", []),
                "next_run_at": ticket["next_run_at"].isoformat() if ticket.get("next_run_at") else None,
                "nextRunAt": ticket["next_run_at"].isoformat() if ticket.get("next_run_at") else None,
                "last_run_at": ticket["last_run_at"].isoformat() if ticket.get("last_run_at") else None,
                "lastGeneratedAt": ticket["last_run_at"].isoformat() if ticket.get("last_run_at") else None,
                "occurrence_count": ticket.get("generated_ticket_count", ticket.get("occurrence_count", 0)),
                "occurrenceCount": ticket.get("generated_ticket_count", ticket.get("occurrence_count", 0)),
                "is_active": ticket.get("status") == "ACTIVE",
                "status": ticket.get("status", "ACTIVE"),
                "created_at": ticket["created_at"].isoformat() if ticket.get("created_at") else None,
                "createdAt": ticket["created_at"].isoformat() if ticket.get("created_at") else None,
                "estimated_days": template_data.get("estimatedDays"),
                "estimatedDays": template_data.get("estimatedDays"),
                "start_date": ticket["start_date"].isoformat() if ticket.get("start_date") else None,
                "startDate": ticket["start_date"].isoformat() if ticket.get("start_date") else None,
                "end_date": ticket["end_date"].isoformat() if ticket.get("end_date") else None,
                "endDate": ticket["end_date"].isoformat() if ticket.get("end_date") else None,
                "max_occurrences": ticket.get("max_occurrences"),
                "maxOccurrences": ticket.get("max_occurrences"),
                # Nested createdBy user object
                "createdBy": {
                    "id": ticket.get("created_by_user_id"),
                    "email": ticket.get("created_by_email"),
                    "firstName": ticket.get("created_by_first_name"),
                    "lastName": ticket.get("created_by_last_name"),
                    "employeeId": ticket.get("created_by_employee_id")
                } if ticket.get("created_by_user_id") else None,
                # Nested assignedUser object
                "assignedUser": {
                    "id": ticket.get("assigned_user_user_id"),
                    "email": ticket.get("assigned_user_email"),
                    "firstName": ticket.get("assigned_user_first_name"),
                    "lastName": ticket.get("assigned_user_last_name"),
                    "employeeId": ticket.get("assigned_user_employee_id")
                } if ticket.get("assigned_user_user_id") else None,
                # Nested project object
                "project": {
                    "id": ticket.get("project_table_id"),
                    "name": ticket.get("project_name"),
                    "description": ticket.get("project_description"),
                    "status": ticket.get("project_status")
                } if ticket.get("project_table_id") else None,
                # Nested department object
                "department": {
                    "id": ticket.get("department_user_id"),
                    "name": ticket.get("department_name"),
                    "code": ticket.get("department_code")
                } if ticket.get("department_user_id") else None
            }
            formatted_tickets.append(formatted_ticket)
        
        return {"recurring_tickets": formatted_tickets}
        
    except Exception as e:
        logger.error(f"Error fetching recurring tickets: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to fetch recurring tickets"
        )


@router.get("/recurring/{recurring_ticket_id}")
async def get_recurring_ticket(
    recurring_ticket_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get a specific recurring ticket with full details"""
    try:
        query = """
            SELECT rt.*,
                   COUNT(t.id) as generated_ticket_count,
                   -- Created by user
                   cb.id as created_by_user_id,
                   cb.email as created_by_email,
                   cb."firstName" as created_by_first_name,
                   cb."lastName" as created_by_last_name,
                   cb."employeeId" as created_by_employee_id,
                   -- Extract IDs from template_data JSONB
                   rt.template_data->>'assignedUserId' as assigned_user_id_from_template,
                   rt.template_data->>'projectId' as project_id_from_template,
                   rt.template_data->>'departmentId' as department_id_from_template,
                   -- Assigned user (from template_data)
                   au.id as assigned_user_user_id,
                   au.email as assigned_user_email,
                   au."firstName" as assigned_user_first_name,
                   au."lastName" as assigned_user_last_name,
                   au."employeeId" as assigned_user_employee_id,
                   -- Project (from template_data)
                   p.id as project_table_id,
                   p.name as project_name,
                   p.description as project_description,
                   p.status as project_status,
                   -- Department (from template_data)
                   d.id as department_user_id,
                   d.name as department_name,
                   d.code as department_code
            FROM recurring_tickets rt
            LEFT JOIN tickets t ON t.recurring_ticket_id = rt.id
            LEFT JOIN users cb ON rt.created_by_id = cb.id
            LEFT JOIN users au ON au.id::text = rt.template_data->>'assignedUserId'
            LEFT JOIN projects p ON p.id::text = rt.template_data->>'projectId'
            LEFT JOIN departments d ON d.id::text = rt.template_data->>'departmentId'
            WHERE rt.id = $1 AND rt.created_by_id = $2
            GROUP BY rt.id, rt.ticket_template_id, rt.template_data, rt.recurrence_type, 
                     rt.interval_value, rt.start_date, rt.end_date, rt.max_occurrences,
                     rt.next_run_at, rt.last_run_at, rt.status, rt.created_by_id, 
                     rt.time_of_day, rt.custom_days_of_week, rt.custom_day_of_month,
                     rt.created_at, rt.updated_at, rt.occurrence_count,
                     cb.id, cb.email, cb."firstName", cb."lastName", cb."employeeId",
                     au.id, au.email, au."firstName", au."lastName", au."employeeId",
                     p.id, p.name, p.description, p.status,
                     d.id, d.name, d.code
        """
        
        result = await DBHelper.query_raw(query, recurring_ticket_id, current_user["id"])
        
        if not result or len(result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Recurring ticket not found"
            )
        
        ticket = result[0]
        
        # Extract template_data for ticket details
        import json
        template_data = {}
        if ticket.get("template_data"):
            if isinstance(ticket["template_data"], dict):
                template_data = ticket["template_data"]
            elif isinstance(ticket["template_data"], str):
                try:
                    template_data = json.loads(ticket["template_data"])
                except:
                    template_data = {}
        
        # Format the response with nested objects
        formatted_ticket = {
            "id": ticket["id"],
            "title": template_data.get("title", "Untitled"),
            "description": template_data.get("description"),
            "severity": template_data.get("severity", "MEDIUM"),
            "impact": template_data.get("impact", "INFORMATIONAL"),
            "urgency": template_data.get("urgency", "NORMAL"),
            "recurrence_type": ticket["recurrence_type"],
            "recurrenceType": ticket["recurrence_type"],
            "interval_value": ticket.get("interval_value", 1),
            "recurrenceInterval": ticket.get("interval_value", 1),
            "custom_days_of_week": ticket.get("custom_days_of_week", []),
            "recurrenceDaysOfWeek": ticket.get("custom_days_of_week", []),
            "next_run_at": ticket["next_run_at"].isoformat() if ticket.get("next_run_at") else None,
            "nextRunAt": ticket["next_run_at"].isoformat() if ticket.get("next_run_at") else None,
            "last_run_at": ticket["last_run_at"].isoformat() if ticket.get("last_run_at") else None,
            "lastGeneratedAt": ticket["last_run_at"].isoformat() if ticket.get("last_run_at") else None,
            "start_date": ticket["start_date"].isoformat() if ticket.get("start_date") else None,
            "startDate": ticket["start_date"].isoformat() if ticket.get("start_date") else None,
            "end_date": ticket.get("end_date").isoformat() if ticket.get("end_date") else None,
            "endDate": ticket.get("end_date").isoformat() if ticket.get("end_date") else None,
            "max_occurrences": ticket.get("max_occurrences"),
            "maxOccurrences": ticket.get("max_occurrences"),
            "occurrence_count": ticket.get("generated_ticket_count", ticket.get("occurrence_count", 0)),
            "occurrenceCount": ticket.get("generated_ticket_count", ticket.get("occurrence_count", 0)),
            "is_active": ticket.get("status") == "ACTIVE",
            "status": ticket.get("status", "ACTIVE"),
            "created_at": ticket["created_at"].isoformat() if ticket.get("created_at") else None,
            "createdAt": ticket["created_at"].isoformat() if ticket.get("created_at") else None,
            "updated_at": ticket["updated_at"].isoformat() if ticket.get("updated_at") else None,
            "updatedAt": ticket["updated_at"].isoformat() if ticket.get("updated_at") else None,
            "created_by_id": ticket.get("created_by_id"),
            "createdById": ticket.get("created_by_id"),
            "project_id": ticket.get("project_id_from_template"),
            "projectId": ticket.get("project_id_from_template"),
            "assigned_user_id": ticket.get("assigned_user_id_from_template"),
            "assignedUserId": ticket.get("assigned_user_id_from_template"),
            "department_id": ticket.get("department_id_from_template"),
            "departmentId": ticket.get("department_id_from_template"),
            "estimated_days": template_data.get("estimatedDays"),
            "estimatedDays": template_data.get("estimatedDays"),
            # Nested createdBy user object
            "createdBy": {
                "id": ticket.get("created_by_user_id"),
                "email": ticket.get("created_by_email"),
                "firstName": ticket.get("created_by_first_name"),
                "lastName": ticket.get("created_by_last_name"),
                "employeeId": ticket.get("created_by_employee_id")
            } if ticket.get("created_by_user_id") else None,
            # Nested assignedUser object
            "assignedUser": {
                "id": ticket.get("assigned_user_user_id"),
                "email": ticket.get("assigned_user_email"),
                "firstName": ticket.get("assigned_user_first_name"),
                "lastName": ticket.get("assigned_user_last_name"),
                "employeeId": ticket.get("assigned_user_employee_id")
            } if ticket.get("assigned_user_user_id") else None,
            # Nested currentAssignee object (same as assignedUser for templates)
            "currentAssignee": {
                "id": ticket.get("assigned_user_user_id"),
                "email": ticket.get("assigned_user_email"),
                "firstName": ticket.get("assigned_user_first_name"),
                "lastName": ticket.get("assigned_user_last_name"),
                "employeeId": ticket.get("assigned_user_employee_id")
            } if ticket.get("assigned_user_user_id") else None,
            # Nested project object
            "project": {
                "id": ticket.get("project_table_id"),
                "name": ticket.get("project_name"),
                "description": ticket.get("project_description"),
                "status": ticket.get("project_status")
            } if ticket.get("project_table_id") else None,
            # Nested department object
            "department": {
                "id": ticket.get("department_user_id"),
                "name": ticket.get("department_name"),
                "code": ticket.get("department_code")
            } if ticket.get("department_user_id") else None
        }
        
        return {"recurring_ticket": formatted_ticket}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching recurring ticket: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to fetch recurring ticket"
        )


@router.patch("/recurring/{recurring_ticket_id}")
async def update_recurring_ticket(
    recurring_ticket_id: str,
    update_data: RecurringTicketUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update a recurring ticket (pause, resume, modify recurrence rules)"""
    try:
        from datetime import datetime
        from app.utils.timezone import get_ist_now, to_naive, parse_ist_datetime
        
        # Verify ownership
        check_query = "SELECT id FROM recurring_tickets WHERE id = $1 AND created_by_id = $2"
        check_result = await DBHelper.query_raw(check_query, recurring_ticket_id, current_user["id"])
        
        if not check_result or len(check_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Recurring ticket not found or access denied"
            )
        
        # Build update query dynamically
        updates = []
        params = []
        param_index = 1
        
        if update_data.recurrenceType:
            updates.append(f"recurrence_type = ${param_index}")
            params.append(update_data.recurrenceType)
            param_index += 1
        
        if update_data.intervalValue is not None:
            updates.append(f"interval_value = ${param_index}")
            params.append(update_data.intervalValue)
            param_index += 1
        
        if update_data.endDate is not None:
            end_date = parse_ist_datetime(update_data.endDate) if update_data.endDate else None
            updates.append(f"end_date = ${param_index}")
            params.append(to_naive(end_date) if end_date else None)
            param_index += 1
        
        if update_data.maxOccurrences is not None:
            updates.append(f"max_occurrences = ${param_index}")
            params.append(update_data.maxOccurrences)
            param_index += 1
        
        if update_data.status:
            updates.append(f"status = ${param_index}")
            params.append(update_data.status)
            param_index += 1
        
        if not updates:
            raise HTTPException(
                status_code=http_status.HTTP_400_BAD_REQUEST,
                detail="No fields to update"
            )
        
        now = to_naive(get_ist_now())
        updates.append(f"updated_at = ${param_index}")
        params.append(now)
        param_index += 1
        
        params.append(recurring_ticket_id)
        
        update_query = f"""
            UPDATE recurring_tickets
            SET {', '.join(updates)}
            WHERE id = ${param_index}
        """
        
        await DBHelper.query_raw(update_query, *params)
        
        logger.info(f"Updated recurring ticket {recurring_ticket_id} by user {current_user['id']}")
        
        return {"message": "Recurring ticket updated successfully"}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error updating recurring ticket: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update recurring ticket"
        )


@router.delete("/recurring/{recurring_ticket_id}")
async def delete_recurring_ticket(
    recurring_ticket_id: str,
    request: Request,
    current_user: dict = Depends(get_current_user)
):
    """Delete a recurring ticket (stops future ticket generation, doesn't delete past tickets)"""
    try:
        # Get recurring ticket details before stopping it
        details_query = """
            SELECT id, title, status, frequency, created_by_id
            FROM recurring_tickets
            WHERE id = $1 AND created_by_id = $2
        """
        check_result = await DBHelper.query_raw(details_query, recurring_ticket_id, current_user["id"])
        
        if not check_result or len(check_result) == 0:
            raise HTTPException(
                status_code=http_status.HTTP_404_NOT_FOUND,
                detail="Recurring ticket not found or access denied"
            )
        
        recurring_ticket = check_result[0]
        ticket_title = recurring_ticket.get("title", "Unknown")
        old_status = recurring_ticket.get("status", "ACTIVE")
        
        # Mark as STOPPED instead of deleting (preserves history)
        # CRITICAL FIX: Clear next_run_at to ensure no future generation attempts
        from app.utils.timezone import get_ist_now, to_naive
        now = to_naive(get_ist_now())
        
        update_query = """
            UPDATE recurring_tickets
            SET status = 'STOPPED', 
                next_run_at = NULL,
                updated_at = $1
            WHERE id = $2
        """
        
        await DBHelper.query_raw(update_query, now, recurring_ticket_id)
        
        # Count existing instances for logging
        count_query = """
            SELECT COUNT(*) as count 
            FROM tickets 
            WHERE recurring_ticket_id = $1 AND is_recurring_instance = true
        """
        count_result = await DBHelper.query_raw(count_query, recurring_ticket_id)
        instance_count = count_result[0].get("count", 0) if count_result else 0
        
        # Audit log the recurring ticket deletion
        await log_ticket_event(
            request=request,
            current_user=current_user,
            action=AuditAction.RECURRING_TICKET_DELETED,
            ticket_id=recurring_ticket_id,
            before={
                "status": old_status,
                "title": ticket_title,
                "existing_instances": instance_count
            },
            after={
                "status": "STOPPED"
            },
            metadata={
                "recurring_ticket_id": recurring_ticket_id,
                "instance_count": instance_count
            },
            fail_on_error=False  # Don't fail the operation if audit logging fails
        )
        
        logger.info(f"Stopped recurring ticket {recurring_ticket_id} by user {current_user['id']} (had {instance_count} instances)")
        
        return {
            "message": "Recurring ticket stopped successfully",
            "recurring_ticket_id": recurring_ticket_id,
            "existing_instances": instance_count,
            "note": "Existing ticket instances will remain, but no new tickets will be generated"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error stopping recurring ticket: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to stop recurring ticket"
        )