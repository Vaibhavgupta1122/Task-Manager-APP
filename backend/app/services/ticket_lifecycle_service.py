"""
Ticket Lifecycle Event Service

Immutable, append-only lifecycle tracking for tickets.
Every significant ticket event is logged here for audit and timeline purposes.

NOTE: This service logs to ticket_lifecycle_events table for ticket-specific timeline.
For enterprise audit logging, use app.services.auditLogger instead or in addition.
"""
from typing import Optional, Dict, Any
from datetime import datetime
import json
from app.db_helper import DBHelper
from app.logger import logger


class LifecycleEventType:
    """Immutable lifecycle event types"""
    TICKET_CREATED = "TICKET_CREATED"
    TICKET_ASSIGNED = "TICKET_ASSIGNED"
    TICKET_REASSIGNED = "TICKET_REASSIGNED"
    TICKET_FORWARDED = "TICKET_FORWARDED"
    STATUS_CHANGED = "STATUS_CHANGED"
    PRIORITY_CHANGED = "PRIORITY_CHANGED"
    SLA_CHANGED = "SLA_CHANGED"
    COMMENT_ADDED = "COMMENT_ADDED"
    TICKET_CLOSED = "TICKET_CLOSED"
    TICKET_REOPENED = "TICKET_REOPENED"


async def log_lifecycle_event(
    ticket_id: str,
    event_type: str,
    user_id: str,
    old_status: Optional[str] = None,
    new_status: Optional[str] = None,
    old_assignee_id: Optional[str] = None,
    new_assignee_id: Optional[str] = None,
    old_department_id: Optional[str] = None,
    new_department_id: Optional[str] = None,
    old_priority: Optional[str] = None,
    new_priority: Optional[str] = None,
    reason: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None
) -> Optional[str]:
    """
    Log an immutable lifecycle event for a ticket.
    
    This is an append-only operation - events cannot be edited or deleted.
    All events are chronological and provide a complete audit trail.
    
    Args:
        ticket_id: The ticket ID
        event_type: Type of event (from LifecycleEventType)
        user_id: User who triggered the event
        old_status: Previous status (for status changes)
        new_status: New status (for status changes)
        old_assignee_id: Previous assignee (for assignment changes)
        new_assignee_id: New assignee (for assignment changes)
        old_department_id: Previous department (for forwarding)
        new_department_id: New department (for forwarding)
        old_priority: Previous priority/severity (for priority changes)
        new_priority: New priority/severity (for priority changes)
        reason: Optional reason for the change
        metadata: Optional additional metadata as dict (will be JSON stringified)
    
    Returns:
        The ID of the created lifecycle event, or None if creation failed
    """
    try:
        import uuid
        from app.utils.timezone import get_ist_now, to_naive
        
        event_id = str(uuid.uuid4())
        now_aware = get_ist_now()
        now = to_naive(now_aware)
        
        # Convert metadata dict to JSON string if provided
        metadata_json = None
        if metadata:
            try:
                metadata_json = json.dumps(metadata)
            except (TypeError, ValueError) as e:
                logger.warning(f"Failed to serialize metadata for lifecycle event: {e}")
                metadata_json = json.dumps({"error": "metadata_serialization_failed"})
        
        insert_query = """
            INSERT INTO ticket_lifecycle_events (
                id, ticket_id, event_type, user_id,
                old_status, new_status,
                old_assignee_id, new_assignee_id,
                old_department_id, new_department_id,
                old_priority, new_priority,
                reason, metadata, created_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            RETURNING id
        """
        
        result = await DBHelper.query_raw(
            insert_query,
            event_id,
            ticket_id,
            event_type,
            user_id,
            old_status,
            new_status,
            old_assignee_id,
            new_assignee_id,
            old_department_id,
            new_department_id,
            old_priority,
            new_priority,
            reason,
            metadata_json,
            now
        )
        
        if result and len(result) > 0:
            logger.info(f"Lifecycle event logged: {event_type} for ticket {ticket_id} by user {user_id}")
            return event_id
        else:
            logger.error(f"Failed to log lifecycle event: {event_type} for ticket {ticket_id}")
            return None
            
    except Exception as e:
        logger.error(f"Error logging lifecycle event: {str(e)}", exc_info=True)
        return None


async def get_ticket_lifecycle_events(ticket_id: str) -> list:
    """
    Get all lifecycle events for a ticket, ordered chronologically.
    
    Args:
        ticket_id: The ticket ID
    
    Returns:
        List of lifecycle events ordered by creation time
    """
    try:
        query = """
            SELECT 
                id, event_type, user_id,
                old_status, new_status,
                old_assignee_id, new_assignee_id,
                old_department_id, new_department_id,
                old_priority, new_priority,
                reason, metadata, created_at
            FROM ticket_lifecycle_events
            WHERE ticket_id = $1
            ORDER BY created_at ASC
        """
        
        result = await DBHelper.query_raw(query, ticket_id)
        return result or []
        
    except Exception as e:
        logger.error(f"Error fetching lifecycle events for ticket {ticket_id}: {str(e)}", exc_info=True)
        return []

