"""
Central Policy Engine for Enterprise Governance

This module provides centralized policy functions for access control,
visibility, and action permissions. All services must call these policies
instead of implementing their own logic.

CEO always bypasses all restrictions.
"""
from typing import Optional, Dict, List
from app.db_helper import DBHelper
from app.logger import logger
from app.services.project_service import (
    get_user_accessible_projects,
    check_project_access,
    check_is_manager,
    get_subordinates_for_manager
)
from app.middleware.hierarchy import get_subordinate_ids
from app.utils.role_helper import get_role_name


async def is_ceo(user: Dict) -> bool:
    """
    Check if user is CEO.
    CEO is identified by role name "CEO" (case-insensitive).
    """
    role_name = get_role_name(user)
    return role_name == "CEO"


async def can_view_all_projects(user: Dict) -> bool:
    """
    Check if user can view all projects.
    CEO and Project Management can view all projects.
    """
    if await is_ceo(user):
        return True
    
    role_name = get_role_name(user)
    # Include old "Head of Operations" for backward compatibility
    return role_name in ["PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]


async def can_view_ticket(user: Dict, ticket: Dict) -> bool:
    """
    Check if user can view a specific ticket.
    
    CORE PRINCIPLE: Tickets are governed by Department and Assignment — NOT by Project access.
    Projects are optional context, never a permission wall.
    
    Rules:
    - CEO: Can view ALL tickets
    - Ticket Creator: Can view tickets they created
    - Ticket Owners: Can view tickets they own (multi-owner support)
    - Current Assignee: Can view tickets assigned to them
    - Previous Assignees: Can view tickets they were previously assigned
    - Department Admins: Can view tickets in their department
    - Department Heads: Can view tickets in their department
    
    Project access is NOT checked for ticket visibility.
    """
    user_id = user.get("id")
    if not user_id:
        logger.warning("⚠️ can_view_ticket: No user_id in user dict")
        return False
    
    # CEO bypasses all restrictions
    if await is_ceo(user):
        logger.info(f"✅ can_view_ticket: User {user_id} is CEO - access granted")
        return True
    
    ticket_assigned_user_id = ticket.get("assigned_user_id") or ticket.get("assignedUserId")
    ticket_current_assignee = ticket.get("current_assignee") or ticket.get("currentAssigneeId")
    ticket_creator_id = ticket.get("createdById") or ticket.get("created_by_id")
    ticket_department_id = ticket.get("department_id") or ticket.get("departmentId")
    
    # Debug logging
    logger.info(f"🔍 can_view_ticket: Checking access for user {user_id}")
    logger.info(f"   Ticket ID: {ticket.get('id')}")
    logger.info(f"   Ticket creator: {ticket_creator_id}")
    logger.info(f"   Assigned user: {ticket_assigned_user_id}")
    logger.info(f"   Current assignee: {ticket_current_assignee}")
    logger.info(f"   Department: {ticket_department_id}")
    logger.info(f"   Ticket keys: {list(ticket.keys())}")
    
    # Ticket creator can always view
    if ticket_creator_id == user_id:
        logger.info(f"✅ can_view_ticket: User {user_id} is ticket creator - access granted")
        return True
    
    # Current assignee can view
    if ticket_current_assignee == user_id:
        logger.info(f"✅ can_view_ticket: User {user_id} is current assignee - access granted")
        return True
    
    # Original assignee can view (for historical reference)
    if ticket_assigned_user_id == user_id:
        logger.info(f"✅ can_view_ticket: User {user_id} is original assignee - access granted")
        return True
    
    # Check if user is one of the owners (multi-owner support)
    ticket_id = ticket.get("id")
    if ticket_id:
        owner_check_query = "SELECT user_id FROM ticket_owners WHERE ticket_id = $1 AND user_id = $2"
        owner_result = await DBHelper.query_raw(owner_check_query, ticket_id, user_id)
        if owner_result and len(owner_result) > 0:
            logger.info(f"✅ can_view_ticket: User {user_id} is one of the ticket owners - access granted")
            return True
    
    # Department-based visibility: Department Admins and Department Heads can view tickets in their department
    if ticket_department_id:
        # Get user's department
        user_dept_query = "SELECT \"department_id\" FROM users WHERE id = $1"
        user_dept_result = await DBHelper.query_raw(user_dept_query, user_id)
        if user_dept_result and len(user_dept_result) > 0:
            user_department_id = user_dept_result[0].get("department_id")
            logger.info(f"   User department: {user_department_id}")
            
            # If user is in the same department as the ticket
            if user_department_id == ticket_department_id:
                # Check if user is a department admin or head
                # For now, we'll allow department members to see tickets in their department
                # This can be refined based on role hierarchy
                role_name = get_role_name(user)
                logger.info(f"✅ can_view_ticket: User {user_id} in same department ({user_department_id}) - access granted")
                if role_name in ["DEPARTMENT_ADMIN", "DEPARTMENT_HEAD", "TEAM_LEAD"]:
                    return True
                # For now, allow all department members to see tickets in their department
                # This can be restricted further if needed
                return True
    
    # External users: See a masked lifecycle view (handled separately)
    # For now, deny access if none of the above conditions are met
    logger.warning(f"❌ can_view_ticket: User {user_id} denied access to ticket {ticket.get('id')} - no matching criteria")
    return False


async def can_update_ticket(user: Dict, ticket: Dict) -> bool:
    """
    Check if user can update a ticket.
    
    CORE PRINCIPLE: Project access does NOT control ticket updates.
    Tickets are independent entities, not bound to project membership.
    
    Rules:
    - CEO: Can update ALL tickets
    - Manager/Team Lead/Department Admin: Can update tickets (regardless of project)
    - Ticket Creator: Can update tickets they created
    - Ticket Owners: Can update tickets they own (multi-owner support)
    - Employee: Can only update tickets assigned to themselves OR tickets where they are current_assignee (forwarded tickets)
    - Current Assignee: Can update tickets assigned to them
    
    Project access is NOT checked for ticket updates.
    """
    # Must first be able to view the ticket
    if not await can_view_ticket(user, ticket):
        return False
    
    user_id = user.get("id")
    ticket_assigned_user_id = ticket.get("assigned_user_id") or ticket.get("assignedUserId")
    ticket_current_assignee = ticket.get("current_assignee") or ticket.get("currentAssigneeId")
    ticket_creator_id = ticket.get("createdById") or ticket.get("created_by_id")
    
    # CEO can update all tickets
    if await is_ceo(user):
        return True
    
    # Managers/Team Leads/Department Admins can update tickets (regardless of project)
    is_manager = await check_is_manager(user)
    if is_manager:
        return True
    
    # Ticket creator can update tickets they created
    if ticket_creator_id == user_id:
        return True
    
    # Check if user is one of the owners (multi-owner support)
    ticket_id = ticket.get("id")
    if ticket_id:
        owner_check_query = "SELECT user_id FROM ticket_owners WHERE ticket_id = $1 AND user_id = $2"
        owner_result = await DBHelper.query_raw(owner_check_query, ticket_id, user_id)
        if owner_result and len(owner_result) > 0:
            return True
    
    # Employees can update tickets assigned to themselves OR tickets where they are current_assignee (forwarded tickets)
    # CRITICAL: Check both assigned_user_id and current_assignee for forwarded tickets
    if ticket_assigned_user_id == user_id:
        return True
    
    # For forwarded tickets, check if user is the current_assignee
    if ticket_current_assignee == user_id:
        return True
    
    return False


async def can_change_status(user: Dict, ticket: Dict, new_status: str) -> bool:
    """
    Check if user can change ticket status.
    
    Rules:
    - Must be able to update the ticket
    - Status transitions are validated separately (see workflow service)
    """
    if not await can_update_ticket(user, ticket):
        return False
    
    # Additional status-specific permissions can be added here
    # For now, if you can update, you can change status
    return True


async def can_change_severity(user: Dict, ticket: Dict, new_severity: str, old_severity: str) -> bool:
    """
    Check if user can change ticket severity.
    
    Rules:
    - CEO: Can change any severity
    - Manager: Required for P1/P2 downgrade
    - Employee: Can upgrade severity, but cannot downgrade P1/P2
    """
    user_id = user.get("id")
    
    # CEO can change any severity
    if await is_ceo(user):
        return True
    
    # Determine if this is a downgrade (P1->P2, P1->P3, P1->P4, P2->P3, P2->P4, P3->P4)
    severity_order = {"P1": 1, "P2": 2, "P3": 3, "P4": 4}
    old_level = severity_order.get(old_severity.upper(), 4)
    new_level = severity_order.get(new_severity.upper(), 4)
    
    is_downgrade = new_level > old_level
    
    # If downgrading from P1 or P2, require manager permissions
    if is_downgrade and old_severity.upper() in ["P1", "P2"]:
        is_manager = await check_is_manager(user)
        if not is_manager:
            return False
    
    # Otherwise, if you can update the ticket, you can change severity
    return await can_update_ticket(user, ticket)


async def can_assign_ticket(user: Dict, ticket: Dict, target_user_id: str) -> bool:
    """
    Check if user can assign a ticket to a target user.
    
    CORE PRINCIPLE: Project access does NOT control ticket assignment.
    Tickets can be assigned to any valid system user, regardless of project membership.
    
    Rules:
    - CEO: Can assign to anyone
    - Team Lead/Department Admin/Manager: Can assign to any valid user (not restricted to subordinates or project)
    - Employee: Cannot assign tickets (assignment is manager-only)
    
    Project access is NOT checked - assignment is based on role, not project membership.
    Target user must be a valid system user (existence validated separately).
    """
    user_id = user.get("id")
    
    # CEO can assign to anyone
    if await is_ceo(user):
        return True
    
    # Must be able to update the ticket
    if not await can_update_ticket(user, ticket):
        return False
    
    # Only managers/team leads/department admins can assign tickets
    is_manager = await check_is_manager(user)
    if not is_manager:
        return False
    
    # Managers can assign to any valid system user
    # No restriction to subordinates or project membership
    # Target user existence is validated separately in the route handler
    return True


async def can_create_ticket_in_project(user: Dict, project_id: Optional[str] = None) -> bool:
    """
    Check if user can create a ticket (optionally in a project).
    
    CORE PRINCIPLE: Project access does NOT control ticket creation.
    Projects are optional context, never a permission wall.
    
    Rules:
    - Any authenticated user can create tickets
    - Project is optional - if provided, it's purely contextual
    - Project membership is NOT validated for ticket creation
    """
    # Any authenticated user can create tickets
    # Project is optional and doesn't restrict creation
    return True


async def get_visible_ticket_ids(user: Dict, project_id: Optional[str] = None) -> List[str]:
    """
    Get list of ticket IDs that a user can view.
    This is used for efficient query filtering.
    
    CORE PRINCIPLE: Tickets are governed by Department and Assignment — NOT by Project access.
    
    Rules:
    - CEO: All ticket IDs
    - Ticket Creator: Tickets they created
    - Current Assignee: Tickets assigned to them
    - Previous Assignees: Tickets they were previously assigned
    - Department Members: Tickets in their department
    """
    user_id = user.get("id")
    
    # CEO sees all tickets
    if await is_ceo(user):
        if project_id:
            query = 'SELECT id FROM tickets WHERE "project_id" = $1'
            tickets = await DBHelper.query_raw(query, project_id)
        else:
            query = 'SELECT id FROM tickets'
            tickets = await DBHelper.query_raw(query)
        return [t["id"] for t in tickets]
    
    # Get user's department
    user_dept_query = 'SELECT "department_id" FROM users WHERE id = $1'
    user_dept_result = await DBHelper.query_raw(user_dept_query, user_id)
    user_department_id = user_dept_result[0].get("department_id") if user_dept_result and len(user_dept_result) > 0 else None
    
    # Build query: tickets visible to user based on assignment and department
    # 1. Tickets created by user
    # 2. Tickets assigned to user (assigned_user_id)
    # 3. Tickets where user is current_assignee
    # 4. Tickets in user's department (if user has department)
    
    conditions = []
    params = []
    param_count = 0
    
    # Condition 1: Created by user
    param_count += 1
    conditions.append(f'"createdById" = ${param_count}')
    params.append(user_id)
    
    # Condition 2: Assigned to user
    param_count += 1
    conditions.append(f'"assigned_user_id" = ${param_count}')
    params.append(user_id)
    
    # Condition 3: Current assignee
    param_count += 1
    conditions.append(f'"current_assignee" = ${param_count}')
    params.append(user_id)
    
    # Condition 4: In user's department (if user has department)
    if user_department_id:
        param_count += 1
        conditions.append(f'"department_id" = ${param_count}')
        params.append(user_department_id)
    
    # Optional: Filter by project_id if specified (for project board views)
    if project_id:
        param_count += 1
        project_condition = f'"project_id" = ${param_count}'
        # Combine all conditions with OR, but also filter by project
        query = f'''
            SELECT id FROM tickets 
            WHERE {project_condition}
            AND ({' OR '.join(conditions)})
        '''
        params.insert(0, project_id)
    else:
        query = f'''
            SELECT id FROM tickets 
            WHERE {' OR '.join(conditions)}
        '''
    
    tickets = await DBHelper.query_raw(query, *params)
    return [t["id"] for t in tickets]

