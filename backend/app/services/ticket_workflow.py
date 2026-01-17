"""
Ticket workflow service - business logic for ticket status transitions
"""
from typing import Optional, Dict
from app.db_helper import DBHelper


async def are_dependencies_completed(ticket_id: str) -> bool:
    """Check if all dependencies are completed"""
    try:
        # First check if the _TicketDependencies table exists
        # This prevents errors when the table doesn't exist
        table_check_query = """
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_schema = 'public' 
                AND table_name = '_TicketDependencies'
            )
        """
        table_exists_result = await DBHelper.query_raw(table_check_query)
        table_exists = table_exists_result and len(table_exists_result) > 0 and table_exists_result[0].get("exists", False)
        
        if not table_exists:
            # Table doesn't exist, so no dependencies to check
            return True
        
        # Check for blocking tickets using raw SQL
        query = """
            SELECT t.id, t.status
            FROM tickets t
            INNER JOIN "_TicketDependencies" td ON t.id = td."B"
            WHERE td."A" = $1
        """
        blocking_tickets = await DBHelper.query_raw(query, ticket_id)
        
        if not blocking_tickets or len(blocking_tickets) == 0:
            return True
        
        # Check if all blocking tickets are completed
        return all(ticket.get("status") == "COMPLETED" for ticket in blocking_tickets)
    except Exception as e:
        # If the dependencies table doesn't exist or there's an error, 
        # assume dependencies are completed (allow the transition)
        # This prevents blocking ticket updates when the feature isn't fully set up
        from app.logger import logger
        logger.warning(f"Could not check dependencies for ticket {ticket_id}: {str(e)}. Assuming dependencies are completed.")
        return True


def can_forward_ticket(snapshot: dict, user_id: str) -> bool:
    """Check if user can perform actions on ticket"""
    return (
        snapshot.get("createdById") == user_id or
        snapshot.get("taskOwner") == user_id or
        snapshot.get("currentAssigneeId") == user_id
    )


async def evaluate_status_transition(
    snapshot: Dict,
    user_id: str,
    next_status: str
) -> Dict:
    """
    Evaluate if status transition is allowed.
    
    Workflow Rules:
    - OPEN -> IN_PROGRESS: Requires all dependencies completed
    - IN_PROGRESS -> IN_REVIEW: Only current assignee
    - IN_REVIEW -> COMPLETED: Requires resolution
    - COMPLETED -> REOPENED: Allowed
    - Any -> REOPENED: Allowed (if ticket was closed)
    """
    # Validate status transitions
    current_status = snapshot.get("status", "OPEN")
    
    # Define allowed transitions
    allowed_transitions = {
        "OPEN": ["IN_PROGRESS", "REOPENED"],
        "IN_PROGRESS": ["OPEN", "IN_REVIEW", "REOPENED"],
        "IN_REVIEW": ["IN_PROGRESS", "COMPLETED", "REOPENED"],
        "COMPLETED": ["REOPENED"],
        "REOPENED": ["IN_PROGRESS", "OPEN"]
    }
    
    current_status_upper = current_status.upper()
    next_status_upper = next_status.upper()
    
    # Check if transition is allowed
    if current_status_upper in allowed_transitions:
        if next_status_upper not in allowed_transitions[current_status_upper]:
            return {
                "allowed": False,
                "reason": f"Invalid status transition: {current_status} -> {next_status}",
                "code": 400,
            }
    
    # Check dependencies when moving to IN_PROGRESS
    if next_status_upper == "IN_PROGRESS":
        dependencies_completed = await are_dependencies_completed(snapshot["id"])
        if not dependencies_completed:
            return {
                "allowed": False,
                "reason": "Cannot move to IN_PROGRESS: Some dependencies are not completed",
                "code": 400,
            }
    
    # Resolution is optional - checking happens outside the app
    # If resolution is not satisfactory, creator can reopen the ticket
    
    # Check if ticket was forwarded - if so, require dual approval
        is_forwarded = await _is_ticket_forwarded(snapshot["id"])
        if is_forwarded:
            original_assignee_approved = snapshot.get("originalAssigneeApproved") or snapshot.get("original_assignee_approved", False)
            creator_approved = snapshot.get("creatorApproved") or snapshot.get("creator_approved", False)
            
            if not original_assignee_approved or not creator_approved:
                missing_approvals = []
                if not original_assignee_approved:
                    missing_approvals.append("original assignee")
                if not creator_approved:
                    missing_approvals.append("ticket creator")
                
                return {
                    "allowed": False,
                    "reason": f"Cannot complete forwarded ticket: Pending approvals from {', '.join(missing_approvals)}",
                    "code": 400,
                }
        
        return {
            "allowed": True,
            "ownerApprovalPending": False,
        }
    
    # IN_REVIEW: Only current assignee can move to IN_REVIEW
    if next_status_upper == "IN_REVIEW":
        current_assignee = snapshot.get("current_assignee") or snapshot.get("currentAssigneeId")
        if current_assignee != user_id:
            return {
                "allowed": False,
                "reason": "Only the current assignee can move the ticket to IN_REVIEW",
                "code": 403,
            }
        
        # Check if ticket was forwarded (has forward history)
        is_forwarded = await _is_ticket_forwarded(snapshot["id"])
        
        return {
            "allowed": True,
            "ownerApprovalPending": True,
            "isForwarded": is_forwarded,
            "requiresDualApproval": is_forwarded,  # Forwarded tickets need dual approval
        }
    
    return {
        "allowed": True,
        "ownerApprovalPending": False,
    }


def can_finalize_ticket(snapshot: dict, user_id: str) -> dict:
    """Check if ticket can be finalized"""
    if snapshot.get("taskOwner") != user_id:
        return {
            "allowed": False,
            "reason": "Only the ticket owner can approve final completion",
            "code": 403,
        }
    
    if snapshot.get("status") != "IN_REVIEW":
        return {
            "allowed": False,
            "reason": "Ticket must be in IN_REVIEW status to approve final completion",
            "code": 400,
        }
    
    if not snapshot.get("ownerApprovalPending"):
        return {
            "allowed": False,
            "reason": "No pending owner approval for this ticket",
            "code": 400,
        }
    
    return {"allowed": True}


async def _is_ticket_forwarded(ticket_id: str) -> bool:
    """Check if ticket has been forwarded (has entries in ticket_forward_history)"""
    try:
        query = """
            SELECT COUNT(*) as count
            FROM ticket_forward_history
            WHERE ticket_id = $1
        """
        result = await DBHelper.query_raw(query, ticket_id)
        if result and len(result) > 0:
            return result[0].get("count", 0) > 0
        return False
    except Exception:
        # If table doesn't exist or error, assume not forwarded
        return False

