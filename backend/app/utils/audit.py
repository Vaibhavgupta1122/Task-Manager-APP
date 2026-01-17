"""
Centralized Audit Logging Utility

This module provides a unified interface for audit logging across the application.
All major actions should be logged through this module.

Audit records include:
- user_id: User who performed the action
- action: Action type (TICKET_CREATED, TICKET_UPDATED, etc.)
- module: Module name (tickets, projects, auth, etc.)
- old_value -> new_value: Field changes (JSON string)
- ticket_id / project_id: Related entity ID
- ip_address: IP address of the user
- timestamp: When the action occurred
"""
from typing import Optional, Dict, Any
from datetime import datetime
import json
import uuid
from app.db_helper import DBHelper
from app.logger import logger
from app.middleware.auth import get_client_ip
from app.utils.timezone import get_ist_now, to_naive


# Action types for different modules
class AuditAction:
    """Standard audit action types"""
    # Ticket actions
    TICKET_CREATED = "TICKET_CREATED"
    TICKET_UPDATED = "TICKET_UPDATED"
    TICKET_STATUS_CHANGED = "TICKET_STATUS_CHANGED"
    TICKET_SEVERITY_CHANGED = "TICKET_SEVERITY_CHANGED"
    TICKET_ASSIGNMENT_CHANGED = "TICKET_ASSIGNMENT_CHANGED"
    TICKET_FORWARDED = "TICKET_FORWARDED"
    TICKET_REOPENED = "TICKET_REOPENED"
    TICKET_DELETED = "TICKET_DELETED"
    
    # Auth actions
    LOGIN = "LOGIN"
    LOGOUT = "LOGOUT"
    PASSWORD_CHANGED = "PASSWORD_CHANGED"
    
    # Project actions
    PROJECT_CREATED = "PROJECT_CREATED"
    PROJECT_UPDATED = "PROJECT_UPDATED"
    PROJECT_APPROVED = "PROJECT_APPROVED"
    PROJECT_REJECTED = "PROJECT_REJECTED"
    
    # User actions
    USER_CREATED = "USER_CREATED"
    USER_UPDATED = "USER_UPDATED"
    USER_ROLE_CHANGED = "USER_ROLE_CHANGED"


async def log_audit(
    user_id: str,
    action: str,
    module: str,
    ip_address: Optional[str] = None,
    ticket_id: Optional[str] = None,
    project_id: Optional[str] = None,
    field_name: Optional[str] = None,
    old_value: Optional[Any] = None,
    new_value: Optional[Any] = None,
    metadata: Optional[Dict[str, Any]] = None
) -> None:
    """
    Create an audit log entry.
    
    Args:
        user_id: ID of the user who performed the action
        action: Action type (use AuditAction constants)
        module: Module name (e.g., "tickets", "auth", "projects")
        ip_address: IP address of the user (auto-detected if not provided)
        ticket_id: Related ticket ID (if applicable)
        project_id: Related project ID (if applicable)
        field_name: Name of the field that changed (if applicable)
        old_value: Old value (will be JSON stringified)
        new_value: New value (will be JSON stringified)
        metadata: Additional metadata (will be JSON stringified)
    """
    try:
        # Prepare values for storage
        old_value_str = None
        new_value_str = None
        metadata_str = None
        
        if old_value is not None:
            if isinstance(old_value, (dict, list)):
                old_value_str = json.dumps(old_value)
            else:
                old_value_str = str(old_value)
        
        if new_value is not None:
            if isinstance(new_value, (dict, list)):
                new_value_str = json.dumps(new_value)
            else:
                new_value_str = str(new_value)
        
        if metadata:
            metadata_str = json.dumps(metadata)
        
        # Insert audit log
        # Note: audit_logs table uses camelCase column names (userId, ticketId, etc.)
        query = """
            INSERT INTO audit_logs (
                id, "userId", action, "fieldName", "oldValue", "newValue",
                "ticketId", "ipAddress", metadata, "createdAt"
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        """
        
        await DBHelper.execute_raw(
            query,
            str(uuid.uuid4()),
            user_id,
            action,
            field_name,
            old_value_str,
            new_value_str,
            ticket_id,
            ip_address,
            metadata_str,
            to_naive(get_ist_now())
        )
        
        logger.debug(f"Audit log created: {action} by {user_id} in {module}")
        
    except Exception as e:
        # Don't fail the main operation if audit logging fails
        logger.error(f"Error creating audit log: {str(e)}", exc_info=True)


async def log_ticket_action(
    user_id: str,
    action: str,
    ticket_id: str,
    ip_address: Optional[str] = None,
    field_name: Optional[str] = None,
    old_value: Optional[Any] = None,
    new_value: Optional[Any] = None,
    metadata: Optional[Dict[str, Any]] = None
) -> None:
    """Helper to log ticket-related actions"""
    await log_audit(
        user_id=user_id,
        action=action,
        module="tickets",
        ip_address=ip_address,
        ticket_id=ticket_id,
        field_name=field_name,
        old_value=old_value,
        new_value=new_value,
        metadata=metadata
    )


async def log_auth_action(
    user_id: str,
    action: str,
    ip_address: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None
) -> None:
    """Helper to log authentication-related actions"""
    await log_audit(
        user_id=user_id,
        action=action,
        module="auth",
        ip_address=ip_address,
        metadata=metadata
    )


async def log_project_action(
    user_id: str,
    action: str,
    project_id: str,
    ip_address: Optional[str] = None,
    field_name: Optional[str] = None,
    old_value: Optional[Any] = None,
    new_value: Optional[Any] = None,
    metadata: Optional[Dict[str, Any]] = None
) -> None:
    """Helper to log project-related actions"""
    await log_audit(
        user_id=user_id,
        action=action,
        module="projects",
        ip_address=ip_address,
        project_id=project_id,
        field_name=field_name,
        old_value=old_value,
        new_value=new_value,
        metadata=metadata
    )

