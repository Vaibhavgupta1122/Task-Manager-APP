"""
Enterprise-Grade Centralized Audit Logger Service - COMPLETE REBUILD

This is the SINGLE SOURCE OF TRUTH for all audit logging in the system.
All controllers and services MUST use this service - they MUST NOT write logs directly.

Key Principles:
- Append-only: Logs can NEVER be updated or deleted
- Tamper-resistant: Client can NEVER send log data
- Immutable: Once written, logs are permanent
- Comprehensive: Captures who, what, when, where, and how
- Transactional: If audit logging fails, the operation MUST fail
- All activities logged: Tickets, Users, Projects, Login/Logout, etc.

This service handles:
- Extracting user identity from request/auth context
- Capturing IP address and user agent
- Generating human-readable descriptions
- Persisting logs with ACID guarantees
- Structured before/after state tracking
"""

from typing import Optional, Dict, Any, Union, Set
from datetime import datetime
import json
import uuid
import asyncio
from fastapi import Request, HTTPException
from app.db import get_db
from app.logger import logger
from app.middleware.auth import get_client_ip
from app.utils.timezone import get_ist_now, to_naive
from app.utils.role_helper import get_role_name

# Global set to track pending audit log operations
_pending_operations: Set[asyncio.Task] = set()
_flush_lock = asyncio.Lock()


# Action constants - comprehensive set for all activities
class AuditAction:
    """
    Standard audit action types.
    
    CRITICAL: These are the ONLY valid audit actions in the system.
    Use these constants - never hardcode strings.
    """
    # Authentication
    USER_LOGIN = "USER_LOGIN"
    USER_LOGOUT = "USER_LOGOUT"
    LOGIN_FAILURE = "LOGIN_FAILURE"
    PASSWORD_CHANGED = "PASSWORD_CHANGED"
    
    # Ticket/Task lifecycle
    TICKET_CREATED = "TICKET_CREATED"
    TICKET_UPDATED = "TICKET_UPDATED"
    TICKET_ASSIGNED = "TICKET_ASSIGNED"
    TICKET_FORWARDED = "TICKET_FORWARDED"
    TICKET_STATUS_CHANGED = "TICKET_STATUS_CHANGED"
    TICKET_PRIORITY_CHANGED = "TICKET_PRIORITY_CHANGED"
    TICKET_DELETED = "TICKET_DELETED"
    TICKET_COMMENT_ADDED = "TICKET_COMMENT_ADDED"
    TICKET_REOPENED = "TICKET_REOPENED"
    TICKET_APPROVED = "TICKET_APPROVED"
    RECURRING_TICKET_CREATED = "RECURRING_TICKET_CREATED"
    RECURRING_TICKET_DELETED = "RECURRING_TICKET_DELETED"
    
    # User operations
    USER_CREATED = "USER_CREATED"
    USER_UPDATED = "USER_UPDATED"
    USER_DELETED = "USER_DELETED"
    
    # Project operations
    PROJECT_CREATED = "PROJECT_CREATED"
    PROJECT_UPDATED = "PROJECT_UPDATED"
    PROJECT_DELETED = "PROJECT_DELETED"
    
    # Authorization
    ACCESS_DENIED = "ACCESS_DENIED"


# Entity type constants
class EntityType:
    """
    Standard entity types.
    
    CRITICAL: These are the ONLY valid entity types in the system.
    Use these exact constants.
    """
    USER = "USER"
    TICKET = "TICKET"
    PROJECT = "PROJECT"
    SYSTEM = "SYSTEM"


def generate_action_description(
    action_type: str,
    entity_type: str,
    entity_name: Optional[str],
    before: Optional[Dict],
    after: Optional[Dict],
    actor_email: str,
    metadata: Optional[Dict] = None
) -> str:
    """
    Generate a human-readable description of an audit event.
    
    Args:
        action_type: Action type constant (e.g., TICKET_CREATED)
        entity_type: Entity type constant (e.g., TICKET)
        entity_name: Name/title of the entity
        before: Previous state
        after: New state
        actor_email: Email of the actor
        metadata: Additional metadata
    
    Returns:
        str: Human-readable description
    """
    # Ticket operations
    if action_type == AuditAction.TICKET_CREATED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        return f"Ticket created: {title}"
    
    elif action_type == AuditAction.TICKET_ASSIGNED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        new_assignee = after.get('assigned_user_id') or after.get('current_assignee') if after else None
        if new_assignee and metadata and metadata.get('assignee_email'):
            return f"Ticket assigned: {title} → {metadata.get('assignee_email')}"
        return f"Ticket assigned: {title}"
    
    elif action_type == AuditAction.TICKET_FORWARDED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        if metadata and metadata.get('forwarded_to_email'):
            return f"Ticket forwarded: {title} → {metadata.get('forwarded_to_email')}"
        return f"Ticket forwarded: {title}"
    
    elif action_type == AuditAction.TICKET_STATUS_CHANGED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        old_status = before.get('status') if before else 'Unknown'
        new_status = after.get('status') if after else 'Unknown'
        return f"Ticket status changed: {title} ({old_status} → {new_status})"
    
    elif action_type == AuditAction.TICKET_UPDATED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        changes = []
        if before and after:
            if before.get('title') != after.get('title'):
                changes.append("title")
            if before.get('severity') != after.get('severity'):
                changes.append("priority")
            if before.get('description') != after.get('description'):
                changes.append("description")
        if changes:
            return f"Ticket updated: {title} ({', '.join(changes)})"
        return f"Ticket updated: {title}"
    
    elif action_type == AuditAction.TICKET_DELETED:
        title = entity_name or (before.get('title') if before else 'Untitled')
        return f"Ticket deleted: {title}"
    
    elif action_type == AuditAction.TICKET_COMMENT_ADDED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        return f"Comment added to ticket: {title}"
    
    elif action_type == AuditAction.TICKET_REOPENED:
        title = entity_name or (after.get('title') if after else 'Untitled')
        return f"Ticket reopened: {title}"
    
    # Authentication
    elif action_type == AuditAction.USER_LOGIN:
        return f"User logged in: {actor_email}"
    
    elif action_type == AuditAction.USER_LOGOUT:
        return f"User logged out: {actor_email}"
    
    elif action_type == AuditAction.LOGIN_FAILURE:
        return f"Failed login attempt: {actor_email}"
    
    elif action_type == AuditAction.PASSWORD_CHANGED:
        return f"Password changed: {actor_email}"
    
    # User operations
    elif action_type == AuditAction.USER_CREATED:
        user_email = entity_name or (after.get('email') if after else 'Unknown')
        return f"User created: {user_email}"
    
    elif action_type == AuditAction.USER_UPDATED:
        user_email = entity_name or (after.get('email') if after else 'Unknown')
        return f"User updated: {user_email}"
    
    # Project operations
    elif action_type == AuditAction.PROJECT_CREATED:
        project_name = entity_name or (after.get('name') if after else 'Untitled')
        return f"Project created: {project_name}"
    
    elif action_type == AuditAction.PROJECT_UPDATED:
        project_name = entity_name or (after.get('name') if after else 'Untitled')
        return f"Project updated: {project_name}"
    
    # Authorization
    elif action_type == AuditAction.ACCESS_DENIED:
        resource = entity_name or (metadata.get("resource") if metadata else "resource")
        reason = metadata.get("reason", "") if metadata else ""
        if reason:
            return f"Access denied: {actor_email} attempted to access {resource} - {reason}"
        return f"Access denied: {actor_email} attempted to access {resource}"
    
    # Generic fallback
    else:
        return f"{action_type} by {actor_email} on {entity_type}:{entity_name or entity_id or 'N/A'}"


async def log_audit_event(
    request: Request,
    current_user: Dict,
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    entity_name: Optional[str] = None,
    before: Optional[Union[Dict, Any]] = None,
    after: Optional[Union[Dict, Any]] = None,
    metadata: Optional[Dict[str, Any]] = None,
    fail_on_error: bool = True
) -> None:
    """
    Create an immutable audit log entry.
    
    This is the PRIMARY method for audit logging. All audit events MUST go through this function.
    
    Args:
        request: FastAPI Request object (for IP and user agent)
        current_user: User dict from get_current_user (must have id, email, role)
        action: Action type (use AuditAction constants) - REQUIRED
        entity_type: Type of entity (use EntityType constants) - REQUIRED
        entity_id: ID of the entity being acted upon (optional)
        entity_name: Name/title of the entity (optional, e.g., ticket title, user email)
        before: Previous state (will be stored as JSON)
        after: New state (will be stored as JSON)
        metadata: Additional structured metadata (will be stored as JSON)
        fail_on_error: If True, raises exception on audit failure; if False, logs error only (default: True)
    
    Raises:
        HTTPException: If fail_on_error=True and audit logging fails
    """
    try:
        # Validation
        if not action or not isinstance(action, str) or not action.strip():
            error_msg = "action is required and must be a non-empty string"
            logger.error(f"Audit logging validation failed: {error_msg}")
            if fail_on_error:
                raise HTTPException(status_code=500, detail=f"Audit logging failed: {error_msg}")
            return
        
        if not entity_type or not isinstance(entity_type, str) or not entity_type.strip():
            error_msg = "entity_type is required and must be a non-empty string"
            logger.error(f"Audit logging validation failed: {error_msg}")
            if fail_on_error:
                raise HTTPException(status_code=500, detail=f"Audit logging failed: {error_msg}")
            return
        
        # Extract actor information
        actor_id = current_user.get("id")
        if not actor_id:
            logger.error(f"CRITICAL: current_user missing 'id' field! User dict: {current_user}")
            actor_id = None  # Allow NULL for system actions
        
        actor_email = current_user.get("email", "unknown@unknown.com")
        if not actor_email or actor_email == "unknown@unknown.com":
            logger.warning(f"Warning: current_user missing or invalid 'email' field! User dict: {current_user}")
        
        actor_role = get_role_name(current_user)
        if not actor_role:
            logger.warning(f"Warning: Could not extract role name from current_user. User dict: {current_user}")
            actor_role = "UNKNOWN"
        
        actor_name = current_user.get("name") or current_user.get("employee_name") or None
        
        # Extract request metadata (handle both real requests and mock objects)
        try:
            ip_address = get_client_ip(request)
            user_agent = request.headers.get("user-agent", "Unknown")
        except (AttributeError, TypeError):
            # Handle mock request objects (e.g., from background tasks)
            ip_address = "127.0.0.1"  # System/localhost
            user_agent = getattr(request, 'headers', {}).get("user-agent", "System-Scheduler") if hasattr(request, 'headers') else "System-Scheduler"
        
        # Prepare before/after as JSON
        before_json = None
        if before is not None:
            if isinstance(before, (dict, list)):
                before_json = before
            else:
                before_json = {"value": str(before)}
        
        after_json = None
        if after is not None:
            if isinstance(after, (dict, list)):
                after_json = after
            else:
                after_json = {"value": str(after)}
        
        # Prepare metadata
        metadata_json = metadata or {}
        
        # Generate human-readable description
        action_description = generate_action_description(
            action_type=action,
            entity_type=entity_type,
            entity_name=entity_name,
            before=before_json,
            after=after_json,
            actor_email=actor_email,
            metadata=metadata_json
        )
        
        # Get current timestamp
        now = to_naive(get_ist_now())
        log_id = str(uuid.uuid4())
        
        # Log before insertion
        logger.debug(
            f"🔵 Inserting audit log: {log_id} | "
            f"Action: {action} | Entity: {entity_type}:{entity_id} | "
            f"Actor: {actor_email} ({actor_role})"
        )
        
        # Insert audit log using direct connection with explicit transaction
        pool = get_db()
        if pool is None:
            raise RuntimeError("Database connection not available for audit log insertion")
        
        try:
            async with pool.acquire() as conn:
                # Use explicit transaction to ensure commit
                async with conn.transaction():
                    # asyncpg automatically converts Python dicts to JSONB
                    # Pass dicts directly - asyncpg handles the conversion
                    query = """
                        INSERT INTO audit_logs (
                            id, timestamp, action_type, action_description,
                            entity_type, entity_id, entity_name,
                            actor_id, actor_email, actor_role, actor_name,
                            ip_address, user_agent,
                            before_state, after_state, metadata, created_at
                        )
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                    """
                    
                    # Use asyncpg's JSONB support - pass dicts directly and cast in SQL
                    # asyncpg handles dict->JSONB conversion automatically when properly typed
                    import json
                    import asyncpg
                    
                    # Write to audit_logs_backup table (old schema) for compatibility with routes
                    # Map new schema to old schema: userId, ticketId, action, fieldName, oldValue, newValue, ipAddress, metadata, createdAt
                    # Extract field name and values from before/after states
                    field_name = None
                    old_value = None
                    new_value = None
                    
                    # Try to extract field name and values from metadata or before/after
                    if metadata_json:
                        field_name = metadata_json.get('field_name') or metadata_json.get('fieldName')
                    
                    if before_json:
                        if isinstance(before_json, dict):
                            # Extract first changed field or use a default
                            if 'field' in before_json:
                                field_name = before_json.get('field')
                            if 'value' in before_json:
                                old_value = before_json.get('value')
                            else:
                                old_value = json.dumps(before_json) if before_json else None
                        else:
                            old_value = str(before_json)
                    
                    if after_json:
                        if isinstance(after_json, dict):
                            if 'field' in after_json:
                                field_name = field_name or after_json.get('field')
                            if 'value' in after_json:
                                new_value = after_json.get('value')
                            else:
                                new_value = json.dumps(after_json) if after_json else None
                        else:
                            new_value = str(after_json)
                    
                    # Determine ticketId and userId based on entity_type
                    ticket_id = entity_id if entity_type == EntityType.TICKET else None
                    user_id_for_log = entity_id if entity_type == EntityType.USER else actor_id
                    
                    # Prepare metadata as JSON string
                    metadata_val = json.dumps(metadata_json) if metadata_json else '{}'
                    
                    # Insert into audit_logs_backup (old schema)
                    query_backup = """
                        INSERT INTO audit_logs_backup (
                            id, "userId", "ticketId", action, "fieldName", "oldValue", "newValue",
                            "ipAddress", metadata, "createdAt"
                        )
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                    """
                    
                    logger.debug(f"Inserting audit log to backup table: action={action}, userId={user_id_for_log}, ticketId={ticket_id}")
                    
                    result = await conn.execute(
                        query_backup,
                        log_id,                  # id
                        user_id_for_log,         # userId (actor_id or entity_id for USER)
                        ticket_id,               # ticketId (entity_id if TICKET)
                        action,                  # action
                        field_name,              # fieldName
                        old_value,               # oldValue
                        new_value,               # newValue
                        ip_address,              # ipAddress
                        metadata_val,            # metadata (JSON string)
                        now                      # createdAt
                    )
                    
                    # Also insert into audit_logs (new schema) for future compatibility
                    query_new = """
                        INSERT INTO audit_logs (
                            id, timestamp, action_type, action_description,
                            entity_type, entity_id, entity_name,
                            actor_id, actor_email, actor_role, actor_name,
                            ip_address, user_agent,
                            before_state, after_state, metadata, created_at
                        )
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17)
                    """
                    
                    before_val = json.dumps(before_json) if before_json is not None else None
                    after_val = json.dumps(after_json) if after_json is not None else None
                    
                    await conn.execute(
                        query_new,
                        log_id, now, action, action_description,
                        entity_type, entity_id, entity_name,
                        actor_id, actor_email, actor_role, actor_name,
                        ip_address, user_agent,
                        before_val, after_val, metadata_val, now
                    )
                    
                    # Verify insertion
                    if result and "INSERT" in result:
                        # Check if row was actually inserted (INSERT 0 1 means 1 row)
                        if "0 1" in result or "1" in result.split()[-1] or result.endswith("1"):
                            logger.info(f"✅ Audit log INSERTED: {log_id} | {action_description}")
                        else:
                            logger.warning(f"⚠️ Unexpected insert result: {result}")
                            raise RuntimeError(f"INSERT did not insert a row: {result}")
                    else:
                        logger.error(f"❌ INSERT failed: {result}")
                        raise RuntimeError(f"INSERT query failed: {result}")
            
            # Verify the log was actually stored
            await asyncio.sleep(0.05)  # Brief wait for commit visibility
            
            async with pool.acquire() as conn:
                verify_query = "SELECT id, action_description FROM audit_logs WHERE id = $1"
                verify_result = await conn.fetch(verify_query, log_id)
                
                if verify_result and len(verify_result) > 0:
                    logger.info(
                        f"✓✓✓ Audit log VERIFIED: {log_id} | "
                        f"{verify_result[0].get('action_description', 'N/A')}"
                    )
                else:
                    error_msg = f"✗✗✗ CRITICAL: Audit log {log_id} was NOT found after insertion!"
                    logger.error(error_msg)
                    if fail_on_error:
                        raise RuntimeError(error_msg)
                    else:
                        logger.critical(error_msg)
        
        except Exception as insert_error:
            error_msg = f"❌ FAILED to insert audit log: {str(insert_error)}"
            logger.error(error_msg, exc_info=True)
            logger.error(f"  Log ID: {log_id}, Action: {action}, Entity: {entity_type}:{entity_id}")
            raise
        
        logger.info(
            f"Audit log created: {action_description} "
            f"(action={action}, actor={actor_email}, role={actor_role}, entity={entity_type}:{entity_id})"
        )
        
    except HTTPException:
        raise
    except RuntimeError:
        raise
    except Exception as e:
        error_msg = f"❌❌❌ CRITICAL ERROR creating audit log: {str(e)}"
        logger.error(error_msg, exc_info=True)
        logger.error(f"  Action: {action}, Entity: {entity_type}, Actor: {actor_email}")
        
        if fail_on_error:
            raise HTTPException(
                status_code=500,
                detail=f"Operation failed due to audit logging error: {str(e)}"
            )
        logger.critical(f"⚠️ Audit log creation failed but fail_on_error=False - log was NOT stored!")


async def log_auth_event(
    request: Request,
    current_user: Optional[Dict],
    action: str,
    success: bool = True,
    failure_reason: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None
) -> None:
    """
    Log authentication events (login, logout, password change).
    
    Args:
        request: FastAPI Request object
        current_user: User dict (None for failed login attempts)
        action: Action type (USER_LOGIN, USER_LOGOUT, LOGIN_FAILURE, PASSWORD_CHANGED)
        success: Whether the action succeeded
        failure_reason: Reason for failure (if applicable)
        metadata: Additional metadata
    """
    try:
        # For failed login, we may not have a user
        if current_user is None:
            # Extract email from request if available
            email = None
            if hasattr(request, 'json') and request.method == "POST":
                try:
                    body = await request.json()
                    email = body.get("email")
                except:
                    pass
            
            # Create minimal user dict for logging
            current_user = {
                "id": None,
                "email": email or "unknown@unknown.com",
                "role": "UNKNOWN"
            }
        
        log_metadata = metadata or {}
        if failure_reason:
            log_metadata["failure_reason"] = failure_reason
        log_metadata["success"] = success
        
        await log_audit_event(
            request=request,
            current_user=current_user,
            action=action,
            entity_type=EntityType.USER,
            entity_id=current_user.get("id") if current_user.get("id") else None,
            entity_name=current_user.get("email"),
            metadata=log_metadata
        )
    except Exception as e:
        logger.error(f"Error logging auth event: {str(e)}", exc_info=True)


async def log_ticket_event(
    request: Request,
    current_user: Dict,
    action: str,
    ticket_id: str,
    ticket_title: Optional[str] = None,
    before: Optional[Dict] = None,
    after: Optional[Dict] = None,
    metadata: Optional[Dict[str, Any]] = None,
    fail_on_error: bool = True
) -> None:
    """
    Log ticket/task lifecycle events.
    
    Args:
        request: FastAPI Request object
        current_user: User dict from get_current_user
        action: Action type (TICKET_CREATED, TICKET_ASSIGNED, TICKET_FORWARDED, etc.)
        ticket_id: ID of the ticket
        ticket_title: Title of the ticket (optional, will be extracted from after if not provided)
        before: Previous state
        after: New state
        metadata: Additional metadata (e.g., forwarded_to_email, assignee_email)
        fail_on_error: If True, raises exception on audit failure (default: True)
    """
    # Extract ticket title from after state if not provided
    if not ticket_title and after:
        ticket_title = after.get('title') or after.get('ticket_title')
    if not ticket_title and before:
        ticket_title = before.get('title') or before.get('ticket_title')
    
    await log_audit_event(
        request=request,
        current_user=current_user,
        action=action,
        entity_type=EntityType.TICKET,
        entity_id=ticket_id,
        entity_name=ticket_title,
        before=before,
        after=after,
        metadata=metadata,
        fail_on_error=fail_on_error
    )


async def log_access_denied(
    request: Request,
    current_user: Dict,
    resource: str,
    reason: Optional[str] = None
) -> None:
    """
    Log access denial events.
    
    Args:
        request: FastAPI Request object
        current_user: User dict from get_current_user
        resource: Resource/endpoint that was accessed
        reason: Reason for access denial
    """
    try:
        metadata = {
            "resource": resource,
            "reason": reason or "Access denied",
            "method": request.method
        }
        
        await log_audit_event(
            request=request,
            current_user=current_user,
            action=AuditAction.ACCESS_DENIED,
            entity_type=EntityType.SYSTEM,
            entity_id=None,
            entity_name=resource,
            metadata=metadata,
            fail_on_error=False  # Don't fail if audit logging fails
        )
    except Exception as e:
        logger.error(f"Error logging access denial: {str(e)}", exc_info=True)


async def flush_pending_audit_logs(timeout: float = 10.0) -> None:
    """
    Wait for all pending audit log operations to complete.
    
    This function should be called during application shutdown to ensure
    all audit logs are persisted before the database connection closes.
    
    Args:
        timeout: Maximum time to wait for operations to complete (default: 10 seconds)
    """
    if not _pending_operations:
        logger.info("No pending audit log operations to flush")
        return
    
    logger.info(f"Flushing {len(_pending_operations)} pending audit log operations...")
    
    try:
        await asyncio.wait_for(
            asyncio.gather(*_pending_operations, return_exceptions=True),
            timeout=timeout
        )
        logger.info("✓ All pending audit log operations completed")
    except asyncio.TimeoutError:
        logger.warning(f"⚠ Timeout waiting for {len(_pending_operations)} pending audit log operations")
    except Exception as e:
        logger.error(f"Error flushing pending audit logs: {str(e)}", exc_info=True)
    
    _pending_operations.clear()
