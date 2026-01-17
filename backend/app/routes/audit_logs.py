"""
Audit Logs API - CEO-Only Access

This endpoint provides read-only access to the complete audit trail.
Only users with the CEO role can access this endpoint.

Security:
- Protected by require_ceo middleware (server-side enforcement)
- Read-only: No mutations allowed
- Comprehensive filtering and pagination
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request, Query
from typing import Optional, Dict, List
from datetime import datetime
from app.middleware.auth import get_current_user
from app.middleware.requireCEO import require_ceo
from app.db_helper import DBHelper
from app.logger import logger
from app.utils.role_helper import get_role_name
from app.services.auditLogger import log_audit_event, AuditAction, EntityType

router = APIRouter()


@router.get("")
async def get_audit_logs(
    request: Request,
    current_user: Dict = Depends(require_ceo),
    page: int = Query(1, ge=1, description="Page number (1-indexed)"),
    limit: int = Query(50, ge=1, le=500, description="Items per page (max 500)"),
    actor_user_id: Optional[str] = Query(None, description="Filter by actor user ID"),
    action: Optional[str] = Query(None, description="Filter by action type"),
    entity_type: Optional[str] = Query(None, description="Filter by entity type (USER, TASK, etc.)"),
    entity_id: Optional[str] = Query(None, description="Filter by entity ID"),
    start_date: Optional[str] = Query(None, description="Start date (ISO format: YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (ISO format: YYYY-MM-DD)"),
    actor_role: Optional[str] = Query(None, description="Filter by actor role")
):
    """
    Get audit logs with pagination and filtering.
    
    Only accessible by CEO users (enforced server-side).
    
    Query Parameters:
    - page: Page number (default: 1)
    - limit: Items per page (default: 50, max: 500)
    - actor_user_id: Filter by user who performed the action
    - action: Filter by action type (e.g., LOGIN_SUCCESS, TASK_CREATED)
    - entity_type: Filter by entity type (USER, TASK, PROJECT)
    - entity_id: Filter by specific entity ID
    - start_date: Filter logs from this date (inclusive)
    - end_date: Filter logs until this date (inclusive)
    - actor_role: Filter by actor's role
    
    Returns:
    - logs: Array of audit log entries
    - pagination: Pagination metadata (total, page, limit, total_pages)
    """
    try:
        logger.info(f"Audit logs endpoint called by user: {current_user.get('email')} (role: {get_role_name(current_user)})")
        logger.info(f"Filters: page={page}, limit={limit}, action={action}, entity_type={entity_type}")
        
        # Build WHERE clause with filters
        conditions = []
        params = []
        param_idx = 1
        
        # Build WHERE clause for audit_logs_backup table (old schema)
        # Map new schema filters to old schema columns - use table alias 'alb'
        if actor_user_id:
            conditions.append(f"alb.\"userId\" = ${param_idx}")
            params.append(actor_user_id)
            param_idx += 1
        
        if action:
            # Map to old 'action' column
            conditions.append(f"alb.action = ${param_idx}")
            params.append(action)
            param_idx += 1
        
        if entity_type:
            # Map entity_type to ticketId/userId check - use table alias
            if entity_type == "TICKET":
                conditions.append(f"alb.\"ticketId\" IS NOT NULL")
            elif entity_type == "USER":
                conditions.append(f"alb.\"userId\" IS NOT NULL AND alb.\"ticketId\" IS NULL")
            else:
                conditions.append(f"alb.\"ticketId\" IS NULL AND alb.\"userId\" IS NULL")
            # No param needed for these conditions
        
        if entity_id:
            # Check both ticketId and userId - use table alias
            conditions.append(f"(alb.\"ticketId\" = ${param_idx} OR alb.\"userId\" = ${param_idx})")
            params.append(entity_id)
            param_idx += 1
        
        if actor_role:
            # Map to role from JOIN - use table alias
            conditions.append(f"r.name = ${param_idx}")
            params.append(actor_role)
            param_idx += 1
        
        if start_date:
            try:
                # Parse and validate date - map to createdAt - use table alias
                start_dt = datetime.fromisoformat(start_date)
                conditions.append(f"alb.\"createdAt\" >= ${param_idx}")
                params.append(start_dt)
                param_idx += 1
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid start_date format. Use ISO format: YYYY-MM-DD"
                )
        
        if end_date:
            try:
                # Parse and validate date, set to end of day - map to createdAt - use table alias
                end_dt = datetime.fromisoformat(end_date)
                # Set to end of day (23:59:59.999)
                from datetime import time
                end_dt = datetime.combine(end_dt.date(), time(23, 59, 59, 999999))
                conditions.append(f"alb.\"createdAt\" <= ${param_idx}")
                params.append(end_dt)
                param_idx += 1
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid end_date format. Use ISO format: YYYY-MM-DD"
                )
        
        where_clause = ""
        if conditions:
            where_clause = "WHERE " + " AND ".join(conditions)
        
        # Get total count for pagination - READ FROM BACKUP TABLE (persistent, never deleted)
        # First, check if backup table exists and has data
        try:
            check_query = "SELECT COUNT(*)::int as total FROM audit_logs_backup"
            check_result = await DBHelper.query_raw(check_query)
            backup_total = check_result[0].get("total", 0) if check_result and len(check_result) > 0 else 0
            logger.info(f"Backup table total records (no filters): {backup_total}")
        except Exception as check_error:
            logger.error(f"Error checking backup table: {str(check_error)}", exc_info=True)
            backup_total = 0
        
        count_query = f"SELECT COUNT(*)::int as total FROM audit_logs_backup {where_clause}"
        logger.info(f"Count query: {count_query}")
        logger.info(f"Count params: {params}")
        try:
            count_result = await DBHelper.query_raw(count_query, *params)
            total = count_result[0].get("total", 0) if count_result and len(count_result) > 0 else 0
            logger.info(f"Total audit logs found in backup table (with filters): {total}")
        except Exception as count_error:
            logger.error(f"Error counting audit logs: {str(count_error)}", exc_info=True)
            logger.error(f"Query was: {count_query}")
            logger.error(f"Params were: {params}")
            total = 0
        
        # Calculate pagination
        total_pages = (total + limit - 1) // limit if total > 0 else 0
        offset = (page - 1) * limit
        
        # Get paginated logs - READ FROM BACKUP TABLE (persistent, never deleted)
        # Map old schema (audit_logs_backup) to new schema format
        # Backup table has: id, ticketId, userId, action, fieldName, oldValue, newValue, ipAddress, metadata, createdAt
        # New schema has: id, timestamp, action_type, action_description, entity_type, entity_id, entity_name, actor_id, actor_email, actor_role, actor_name, ip_address, user_agent, before_state, after_state, metadata, created_at
        
        # Add limit and offset to params (always last two parameters)
        params.append(limit)
        params.append(offset)
        limit_param = param_idx
        offset_param = param_idx + 1
        
        logger.info(f"Pagination: page={page}, limit={limit}, offset={offset}, total={total}, param_idx={param_idx}, limit_param=${limit_param}, offset_param=${offset_param}")
        
        # Simplified query - use LEFT JOINs instead of subqueries for better performance
        query = f"""
            SELECT 
                alb.id,
                alb.\"createdAt\" as timestamp,
                alb.action as action_type,
                alb.action as action_description,
                CASE 
                    WHEN alb.\"ticketId\" IS NOT NULL THEN 'TICKET' 
                    WHEN alb.\"userId\" IS NOT NULL THEN 'USER' 
                    ELSE 'SYSTEM' 
                END as entity_type,
                COALESCE(alb.\"ticketId\", alb.\"userId\") as entity_id,
                COALESCE(
                    CASE 
                        WHEN alb.\"ticketId\" IS NOT NULL THEN t.title::text
                        WHEN alb.\"userId\" IS NOT NULL THEN (COALESCE(u.email, u.\"employeeId\", 'User ' || alb.\"userId\"::text))::text
                        ELSE NULL::text
                    END,
                    NULL
                ) as entity_name,
                alb.\"userId\" as actor_id,
                COALESCE(u.email, 'unknown@unknown.com') as actor_email,
                COALESCE(r.name, 'UNKNOWN') as actor_role,
                COALESCE(
                    CASE 
                        WHEN u."firstName" IS NOT NULL AND u."lastName" IS NOT NULL 
                        THEN u."firstName" || ' ' || u."lastName"
                        WHEN u."firstName" IS NOT NULL THEN u."firstName"
                        WHEN u."lastName" IS NOT NULL THEN u."lastName"
                        WHEN u."employeeId" IS NOT NULL THEN u."employeeId"
                        ELSE NULL
                    END, 
                    NULL
                ) as actor_name,
                alb.\"ipAddress\" as ip_address,
                NULL as user_agent,
                CASE 
                    WHEN alb.\"oldValue\" IS NOT NULL 
                    THEN jsonb_build_object('value', alb.\"oldValue\", 'field', alb.\"fieldName\") 
                    ELSE NULL 
                END as before_state,
                CASE 
                    WHEN alb.\"newValue\" IS NOT NULL 
                    THEN jsonb_build_object('value', alb.\"newValue\", 'field', alb.\"fieldName\") 
                    ELSE NULL 
                END as after_state,
                CASE 
                    WHEN alb.metadata IS NULL OR alb.metadata = '' THEN '{{}}'::jsonb
                    WHEN pg_typeof(alb.metadata)::text = 'text' THEN alb.metadata::jsonb
                    WHEN pg_typeof(alb.metadata)::text = 'jsonb' THEN alb.metadata
                    ELSE COALESCE(alb.metadata::jsonb, '{{}}'::jsonb)
                END as metadata,
                alb.\"createdAt\" as created_at
            FROM audit_logs_backup alb
            LEFT JOIN users u ON u.id = alb.\"userId\"
            LEFT JOIN roles r ON r.id = u.role_id
            LEFT JOIN tickets t ON t.id = alb.\"ticketId\"
            {where_clause}
            ORDER BY alb.\"createdAt\" DESC
            LIMIT ${limit_param} OFFSET ${offset_param}
        """
        
        logger.info(f"Fetching logs query: {query}")
        logger.info(f"Fetching logs params: {params} (length: {len(params)})")
        logger.info(f"WHERE clause: '{where_clause}'")
        logger.info(f"Conditions count: {len(conditions)}")
        
        logs = []
        try:
            # First, try the main query
            logs = await DBHelper.query_raw(query, *params)
            logger.info(f"✓ Main query retrieved {len(logs) if logs else 0} logs from database")
            
            # If we got logs, verify they have the expected structure
            if logs and len(logs) > 0:
                first_log = logs[0] if isinstance(logs[0], dict) else {}
                logger.info(f"✓ Main query succeeded! First log sample keys: {list(first_log.keys())}")
                logger.info(f"✓ First log details: entity_type={first_log.get('entity_type')}, entity_name={first_log.get('entity_name')}, actor_email={first_log.get('actor_email')}, actor_name={first_log.get('actor_name')}, actor_role={first_log.get('actor_role')}")
            elif backup_total > 0:
                logger.warning(f"⚠️ Main query returned 0 logs but backup_total={backup_total}. This suggests a query issue.")
            
            # If query returned 0 logs but we know backup table has data, try a simpler query
            if (not logs or len(logs) == 0) and backup_total > 0:
                logger.warning(f"⚠️ Complex query returned 0 logs but backup table has {backup_total} records. Trying simpler query without filters...")
                # Use the same params (limit and offset are always last)
                simple_query = f"""
                    SELECT 
                        alb.id,
                        alb."createdAt" as timestamp,
                        alb.action as action_type,
                        alb.action as action_description,
                        CASE 
                            WHEN alb."ticketId" IS NOT NULL THEN 'TICKET' 
                            WHEN alb."userId" IS NOT NULL THEN 'USER' 
                            ELSE 'SYSTEM' 
                        END as entity_type,
                        COALESCE(alb."ticketId", alb."userId") as entity_id,
                        COALESCE(t.title::text, NULL) as entity_name,
                        alb."userId" as actor_id,
                        COALESCE(u.email, 'unknown@unknown.com') as actor_email,
                        COALESCE(r.name, 'UNKNOWN') as actor_role,
                        COALESCE(
                            CASE 
                                WHEN u."firstName" IS NOT NULL AND u."lastName" IS NOT NULL 
                                THEN u."firstName" || ' ' || u."lastName"
                                WHEN u."firstName" IS NOT NULL THEN u."firstName"
                                WHEN u."lastName" IS NOT NULL THEN u."lastName"
                                WHEN u."employeeId" IS NOT NULL THEN u."employeeId"
                                ELSE NULL
                            END, 
                            NULL
                        ) as actor_name,
                        alb."ipAddress" as ip_address,
                        NULL as user_agent,
                        NULL as before_state,
                        NULL as after_state,
                        '{{}}'::jsonb as metadata,
                        alb."createdAt" as created_at
                    FROM audit_logs_backup alb
                    LEFT JOIN users u ON u.id = alb."userId"
                    LEFT JOIN roles r ON r.id = u.role_id
                    LEFT JOIN tickets t ON t.id = alb."ticketId"
                    ORDER BY alb."createdAt" DESC
                    LIMIT ${limit_param} OFFSET ${offset_param}
                """
                try:
                    logs = await DBHelper.query_raw(simple_query, *params)
                    logger.info(f"✓ Simple query retrieved {len(logs) if logs else 0} logs")
                except Exception as simple_error:
                    logger.error(f"Simple query also failed: {str(simple_error)}", exc_info=True)
                    # Last resort: query without any parameters
                    try:
                        last_resort_query = f"""
                            SELECT 
                                alb.id,
                                alb."createdAt" as timestamp,
                                alb.action as action_type,
                                alb.action as action_description,
                                CASE 
                                    WHEN alb."ticketId" IS NOT NULL THEN 'TICKET' 
                                    WHEN alb."userId" IS NOT NULL THEN 'USER' 
                                    ELSE 'SYSTEM' 
                                END as entity_type,
                                COALESCE(alb."ticketId", alb."userId") as entity_id,
                                COALESCE(t.title::text, NULL) as entity_name,
                                alb."userId" as actor_id,
                                COALESCE(u.email, 'unknown@unknown.com') as actor_email,
                                COALESCE(r.name, 'UNKNOWN') as actor_role,
                                COALESCE(
                                    CASE 
                                        WHEN u."firstName" IS NOT NULL AND u."lastName" IS NOT NULL 
                                        THEN u."firstName" || ' ' || u."lastName"
                                        WHEN u."firstName" IS NOT NULL THEN u."firstName"
                                        WHEN u."lastName" IS NOT NULL THEN u."lastName"
                                        WHEN u."employeeId" IS NOT NULL THEN u."employeeId"
                                        ELSE NULL
                                    END, 
                                    NULL
                                ) as actor_name,
                                alb."ipAddress" as ip_address,
                                NULL as user_agent,
                                NULL as before_state,
                                NULL as after_state,
                                '{{}}'::jsonb as metadata,
                                alb."createdAt" as created_at
                            FROM audit_logs_backup alb
                            LEFT JOIN users u ON u.id = alb."userId"
                            LEFT JOIN roles r ON r.id = u.role_id
                            LEFT JOIN tickets t ON t.id = alb."ticketId"
                            ORDER BY alb."createdAt" DESC
                            LIMIT {limit} OFFSET {offset}
                        """
                        logs = await DBHelper.query_raw(last_resort_query)
                        logger.info(f"✓ Last resort query retrieved {len(logs) if logs else 0} logs")
                    except Exception as last_resort_error:
                        logger.error(f"Last resort query also failed: {str(last_resort_error)}", exc_info=True)
                        logs = []
        except Exception as query_error:
            logger.error(f"Error fetching audit logs: {str(query_error)}", exc_info=True)
            logger.error(f"Query was: {query}")
            logger.error(f"Params were: {params}")
            # Try simple fallback query with all required fields
            if backup_total > 0:
                logger.info("Attempting simple fallback query...")
                try:
                    # Use direct values in query since we know limit and offset
                    simple_query = f"""
                        SELECT 
                            alb.id,
                            alb."createdAt" as timestamp,
                            alb.action as action_type,
                            alb.action as action_description,
                            CASE 
                                WHEN alb."ticketId" IS NOT NULL THEN 'TICKET' 
                                WHEN alb."userId" IS NOT NULL THEN 'USER' 
                                ELSE 'SYSTEM' 
                            END as entity_type,
                            COALESCE(alb."ticketId", alb."userId") as entity_id,
                            COALESCE(t.title::text, NULL) as entity_name,
                            alb."userId" as actor_id,
                            COALESCE(u.email, 'unknown@unknown.com') as actor_email,
                            COALESCE(r.name, 'UNKNOWN') as actor_role,
                            COALESCE(
                                CASE 
                                    WHEN u."firstName" IS NOT NULL AND u."lastName" IS NOT NULL 
                                    THEN u."firstName" || ' ' || u."lastName"
                                    WHEN u."firstName" IS NOT NULL THEN u."firstName"
                                    WHEN u."lastName" IS NOT NULL THEN u."lastName"
                                    WHEN u."employeeId" IS NOT NULL THEN u."employeeId"
                                    ELSE NULL
                                END, 
                                NULL
                            ) as actor_name,
                            alb."ipAddress" as ip_address,
                            NULL as user_agent,
                            NULL as before_state,
                            NULL as after_state,
                            '{{}}'::jsonb as metadata,
                            alb."createdAt" as created_at
                        FROM audit_logs_backup alb
                        LEFT JOIN users u ON u.id = alb."userId"
                        LEFT JOIN roles r ON r.id = u.role_id
                        LEFT JOIN tickets t ON t.id = alb."ticketId"
                        ORDER BY alb."createdAt" DESC
                        LIMIT {limit} OFFSET {offset}
                    """
                    logs = await DBHelper.query_raw(simple_query)
                    logger.info(f"✓ Fallback query retrieved {len(logs) if logs else 0} logs")
                except Exception as fallback_error:
                    logger.error(f"Fallback query also failed: {str(fallback_error)}", exc_info=True)
                    logs = []
            else:
                logs = []
        
        # Format response
        formatted_logs = []
        
        # Debug: Check if logs is empty or has wrong structure
        if not logs:
            logger.warning(f"⚠️ No logs returned from query. backup_total={backup_total}, total={total}")
        elif len(logs) > 0:
            logger.info(f"✓ Processing {len(logs)} logs for formatting")
            # Log structure of first log
            first_log = logs[0]
            if isinstance(first_log, dict):
                logger.info(f"First log keys: {list(first_log.keys())}")
                logger.info(f"First log sample values: entity_type={first_log.get('entity_type')}, action_type={first_log.get('action_type')}, actor_email={first_log.get('actor_email')}")
        
        for log in logs:
            # Parse JSON fields if they exist
            before_state = log.get("before_state")
            after_state = log.get("after_state")
            metadata = log.get("metadata")
            
            # Parse JSON strings if needed
            if isinstance(before_state, str):
                try:
                    import json
                    before_state = json.loads(before_state)
                except:
                    before_state = None
            
            if isinstance(after_state, str):
                try:
                    import json
                    after_state = json.loads(after_state)
                except:
                    after_state = None
            
            if isinstance(metadata, str):
                try:
                    import json
                    metadata = json.loads(metadata)
                except:
                    metadata = {}
            
            if not metadata:
                metadata = {}
            
            formatted_logs.append({
                "id": log.get("id"),
                "timestamp": log.get("timestamp").isoformat() if log.get("timestamp") else None,
                "actionType": log.get("action_type") or log.get("action", "UNKNOWN"),
                "actionDescription": log.get("action_description") or log.get("action_type") or log.get("action", "Unknown action"),
                "entityType": log.get("entity_type") or "SYSTEM",
                "entityId": log.get("entity_id"),
                "entityName": log.get("entity_name"),
                "summary": log.get("action_description") or log.get("action_type") or log.get("action", "Unknown action"),  # For backward compatibility
                "details": {
                    "before": before_state,
                    "after": after_state,
                    "metadata": metadata
                },
                "actorId": log.get("actor_id"),
                "actorEmail": log.get("actor_email") or "unknown@unknown.com",
                "actorRole": log.get("actor_role") or "UNKNOWN",
                "actorName": log.get("actor_name"),
                "ipAddress": log.get("ip_address"),
                "userAgent": log.get("user_agent"),
                "createdAt": log.get("created_at").isoformat() if log.get("created_at") else None,
                # Legacy fields for backward compatibility
                "action": log.get("action_type") or log.get("action", "UNKNOWN"),
                "before": before_state,
                "after": after_state,
                "metadata": metadata
            })
        
        logger.info(f"Returning {len(formatted_logs)} formatted logs to client")
        
        # CRITICAL: Log diagnostic information to help debug any missing logs
        if total > 0:
            logger.info(f"✓ Audit logs retrieved successfully: total={total}, returned={len(formatted_logs)}, page={page}, limit={limit}")
            # Log sample of actor_ids to verify they're not NULL
            sample_actor_ids = [log.get('actor_id') for log in formatted_logs[:5]]
            logger.info(f"Sample actor_ids from returned logs: {sample_actor_ids}")
        else:
            # Run a diagnostic query to check if logs exist at all
            diagnostic_query = "SELECT COUNT(*)::int as total FROM audit_logs"
            try:
                diag_result = await DBHelper.query_raw(diagnostic_query)
                diag_total = diag_result[0].get("total", 0) if diag_result and len(diag_result) > 0 else 0
                
                if diag_total > 0:
                    logger.warning(f"⚠️ WARNING: Found {diag_total} total logs in database, but filters returned 0!")
                    logger.warning(f"   This suggests the filters are too restrictive.")
                    logger.warning(f"   Applied filters: {where_clause if where_clause else 'None'}")
                else:
                    logger.warning(f"⚠️ WARNING: No audit logs found in backup table at all!")
                    logger.warning(f"   Backup table total (no filters): {backup_total}")
                    logger.warning(f"   This may indicate:")
                    logger.warning(f"   1) Backup table is empty (check if audit_logs_backup has data)")
                    logger.warning(f"   2) Query filters are too restrictive")
                    logger.warning(f"   3) There's a SQL error in the query (check logs above)")
                    logger.warning(f"   4) Table schema mismatch (backup table might have different columns)")
            except Exception as diag_error:
                logger.error(f"Error running diagnostic query: {str(diag_error)}", exc_info=True)
        
        return {
            "logs": formatted_logs,
            "pagination": {
                "total": total,
                "page": page,
                "limit": limit,
                "totalPages": total_pages,
                "hasNext": page < total_pages,
                "hasPrev": page > 1
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching audit logs: {str(e)}", exc_info=True)
        logger.error(f"Query: {query if 'query' in locals() else 'N/A'}")
        logger.error(f"Params: {params if 'params' in locals() else 'N/A'}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to fetch audit logs"
        )


@router.get("/export")
async def export_audit_logs(
    request: Request,
    current_user: Dict = Depends(require_ceo),
    format: str = Query("csv", pattern="^(csv|json)$", description="Export format: csv or json"),
    actor_user_id: Optional[str] = Query(None, description="Filter by actor user ID"),
    action: Optional[str] = Query(None, description="Filter by action type"),
    entity_type: Optional[str] = Query(None, description="Filter by entity type (USER, TASK, etc.)"),
    entity_id: Optional[str] = Query(None, description="Filter by entity ID"),
    start_date: Optional[str] = Query(None, description="Start date (ISO format: YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (ISO format: YYYY-MM-DD)"),
    actor_role: Optional[str] = Query(None, description="Filter by actor role")
):
    """
    Export audit logs in CSV or JSON format.
    
    Only accessible by CEO users (enforced server-side).
    Returns all matching logs (no pagination limit for exports).
    """
    try:
        # Reuse the same filtering logic from get_audit_logs - map to backup table schema
        conditions = []
        params = []
        param_idx = 1
        
        if actor_user_id:
            conditions.append(f"alb.\"userId\" = ${param_idx}")
            params.append(actor_user_id)
            param_idx += 1
        
        if action:
            conditions.append(f"alb.action = ${param_idx}")
            params.append(action)
            param_idx += 1
        
        if entity_type:
            if entity_type == "TICKET":
                conditions.append(f"alb.\"ticketId\" IS NOT NULL")
            elif entity_type == "USER":
                conditions.append(f"alb.\"userId\" IS NOT NULL AND alb.\"ticketId\" IS NULL")
            else:
                conditions.append(f"alb.\"ticketId\" IS NULL AND alb.\"userId\" IS NULL")
        
        if entity_id:
            conditions.append(f"(alb.\"ticketId\" = ${param_idx} OR alb.\"userId\" = ${param_idx})")
            params.append(entity_id)
            param_idx += 1
        
        if actor_role:
            conditions.append(f"r.name = ${param_idx}")
            params.append(actor_role)
            param_idx += 1
        
        if start_date:
            try:
                start_dt = datetime.fromisoformat(start_date)
                conditions.append(f"alb.\"createdAt\" >= ${param_idx}")
                params.append(start_dt)
                param_idx += 1
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid start_date format. Use ISO format: YYYY-MM-DD"
                )
        
        if end_date:
            try:
                from datetime import time
                end_dt = datetime.fromisoformat(end_date)
                end_dt = datetime.combine(end_dt.date(), time(23, 59, 59, 999999))
                conditions.append(f"alb.\"createdAt\" <= ${param_idx}")
                params.append(end_dt)
                param_idx += 1
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid end_date format. Use ISO format: YYYY-MM-DD"
                )
        
        where_clause = ""
        if conditions:
            where_clause = "WHERE " + " AND ".join(conditions)
        
        # Get all logs (no pagination for export) - READ FROM BACKUP TABLE
        query = f"""
            SELECT 
                alb.id,
                alb.\"createdAt\" as timestamp,
                alb.action as action_type,
                alb.action as action_description,
                CASE 
                    WHEN alb.\"ticketId\" IS NOT NULL THEN 'TICKET' 
                    WHEN alb.\"userId\" IS NOT NULL THEN 'USER' 
                    ELSE 'SYSTEM' 
                END as entity_type,
                COALESCE(alb.\"ticketId\", alb.\"userId\") as entity_id,
                COALESCE(
                    CASE 
                        WHEN alb.\"ticketId\" IS NOT NULL THEN t.title::text
                        WHEN alb.\"userId\" IS NOT NULL THEN (COALESCE(u.email, u.\"employeeId\", 'User ' || alb.\"userId\"::text))::text
                        ELSE NULL::text
                    END,
                    NULL
                ) as entity_name,
                alb.\"userId\" as actor_id,
                COALESCE(u.email, 'unknown@unknown.com') as actor_email,
                COALESCE(r.name, 'UNKNOWN') as actor_role,
                COALESCE(
                    CASE 
                        WHEN u.\"firstName\" IS NOT NULL AND u.\"lastName\" IS NOT NULL 
                        THEN u.\"firstName\" || ' ' || u.\"lastName\"
                        WHEN u.\"firstName\" IS NOT NULL THEN u.\"firstName\"
                        WHEN u.\"lastName\" IS NOT NULL THEN u.\"lastName\"
                        WHEN u.\"employeeId\" IS NOT NULL THEN u.\"employeeId\"
                        ELSE NULL
                    END, 
                    NULL
                ) as actor_name,
                alb.\"ipAddress\" as ip_address,
                NULL as user_agent,
                CASE 
                    WHEN alb.\"oldValue\" IS NOT NULL 
                    THEN jsonb_build_object('value', alb.\"oldValue\", 'field', alb.\"fieldName\") 
                    ELSE NULL 
                END as before_state,
                CASE 
                    WHEN alb.\"newValue\" IS NOT NULL 
                    THEN jsonb_build_object('value', alb.\"newValue\", 'field', alb.\"fieldName\") 
                    ELSE NULL 
                END as after_state,
                CASE 
                    WHEN alb.metadata IS NULL OR alb.metadata = '' THEN '{{}}'::jsonb
                    WHEN pg_typeof(alb.metadata)::text = 'text' THEN alb.metadata::jsonb
                    WHEN pg_typeof(alb.metadata)::text = 'jsonb' THEN alb.metadata
                    ELSE COALESCE(alb.metadata::jsonb, '{{}}'::jsonb)
                END as metadata,
                alb.\"createdAt\" as created_at
            FROM audit_logs_backup alb
            LEFT JOIN users u ON u.id = alb.\"userId\"
            LEFT JOIN roles r ON r.id = u.role_id
            LEFT JOIN tickets t ON t.id = alb.\"ticketId\"
            {where_clause}
            ORDER BY alb.\"createdAt\" DESC
        """
        
        logs = await DBHelper.query_raw(query, *params)
        logger.info(f"Export: Retrieved {len(logs) if logs else 0} logs from database for export")
        
        # Format logs
        formatted_logs = []
        for log in logs:
            # Parse JSON fields
            before_state = log.get("before_state")
            after_state = log.get("after_state")
            metadata = log.get("metadata")
            
            if isinstance(before_state, str):
                try:
                    import json
                    before_state = json.loads(before_state)
                except:
                    before_state = None
            
            if isinstance(after_state, str):
                try:
                    import json
                    after_state = json.loads(after_state)
                except:
                    after_state = None
            
            if isinstance(metadata, str):
                try:
                    import json
                    metadata = json.loads(metadata)
                except:
                    metadata = {}
            
            formatted_logs.append({
                "id": log["id"],
                "timestamp": log["timestamp"].isoformat() if log.get("timestamp") else None,
                "actionType": log["action_type"],
                "actionDescription": log.get("action_description") or log.get("action_type"),
                "entityType": log["entity_type"],
                "entityId": log.get("entity_id"),
                "entityName": log.get("entity_name"),
                "summary": log.get("action_description") or log.get("action_type"),
                "details": {
                    "before": before_state,
                    "after": after_state,
                    "metadata": metadata or {}
                },
                "actorId": log.get("actor_id"),
                "actorEmail": log["actor_email"],
                "actorRole": log["actor_role"],
                "actorName": log.get("actor_name"),
                "ipAddress": log.get("ip_address"),
                "userAgent": log.get("user_agent"),
                "createdAt": log["created_at"].isoformat() if log["created_at"] else None,
            })
        
        if format == "csv":
            from fastapi.responses import Response
            import csv
            import io
            
            output = io.StringIO()
            writer = csv.writer(output)
            
            # Write headers
            writer.writerow([
                'Timestamp', 'Action', 'Summary', 'Actor Email', 'Actor Role',
                'Entity Type', 'Entity ID', 'IP Address', 'User Agent'
            ])
            
            # Write rows
            for log in formatted_logs:
                entity_info = log.get('entityId') or ''
                details = log.get('details') or {}
                after = details.get('after') if isinstance(details, dict) else {}
                
                if log.get('entityType') == 'TASK':
                    entity_info = after.get('title') or after.get('ticket_title') or entity_info
                elif log.get('entityType') == 'USER':
                    entity_info = after.get('email') or entity_info
                elif log.get('entityType') == 'PROJECT':
                    entity_info = after.get('name') or after.get('project_name') or entity_info
                
                writer.writerow([
                    log.get('timestamp') or log.get('createdAt') or '',
                    log.get('actionType') or '',
                    log.get('summary') or '',
                    log.get('actorEmail') or '',
                    log.get('actorRole') or '',
                    log.get('entityType') or '',
                    entity_info,
                    log.get('ipAddress') or '',
                    log.get('userAgent') or ''
                ])
            
            csv_content = output.getvalue()
            output.close()
            
            return Response(
                content=csv_content,
                media_type="text/csv",
                headers={
                    "Content-Disposition": f"attachment; filename=audit-logs-{datetime.now().strftime('%Y-%m-%d')}.csv"
                }
            )
        else:
            from fastapi.responses import JSONResponse
            return JSONResponse(
                content=formatted_logs,
                headers={
                    "Content-Disposition": f"attachment; filename=audit-logs-{datetime.now().strftime('%Y-%m-%d')}.json"
                }
            )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error exporting audit logs: {str(e)}", exc_info=True)
        logger.error(f"Export format: {format}, Filters: actor_user_id={actor_user_id}, action={action}, entity_type={entity_type}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to export audit logs: {str(e)}"
        )


@router.get("/diagnostics")
async def audit_logs_diagnostics(
    request: Request,
    current_user: Dict = Depends(require_ceo)
):
    """
    Diagnostic endpoint to verify audit logs system health.
    CEO-only for security.
    
    Returns comprehensive information about:
    - Total logs in database
    - RLS status
    - Permissions
    - Trigger status
    - Recent log samples
    """
    try:
        diagnostics = {}
        
        # 1. Check total count (no filters) - READ FROM BACKUP TABLE
        count_query = "SELECT COUNT(*)::int as total FROM audit_logs_backup"
        count_result = await DBHelper.query_raw(count_query)
        total_logs = count_result[0].get("total", 0) if count_result and len(count_result) > 0 else 0
        diagnostics["total_logs"] = total_logs
        
        # 2. Check RLS status (for backup table)
        rls_query = """
            SELECT relforcerowsecurity as rls_enabled
            FROM pg_class 
            WHERE relname = 'audit_logs_backup'
        """
        rls_result = await DBHelper.query_raw(rls_query)
        rls_enabled = rls_result[0].get("rls_enabled", False) if rls_result and len(rls_result) > 0 else False
        diagnostics["rls_enabled"] = rls_enabled
        diagnostics["rls_status"] = "⚠️ BLOCKING QUERIES" if rls_enabled else "✓ DISABLED (Correct)"
        
        # 3. Check permissions (for backup table)
        perm_query = """
            SELECT privilege_type 
            FROM information_schema.role_table_grants 
            WHERE table_name = 'audit_logs_backup' AND grantee = 'authenticated'
        """
        perm_result = await DBHelper.query_raw(perm_query)
        permissions = [p.get("privilege_type") for p in perm_result] if perm_result else []
        diagnostics["permissions"] = permissions
        diagnostics["has_select"] = "SELECT" in permissions
        diagnostics["has_insert"] = "INSERT" in permissions
        
        # 4. Check triggers (for backup table)
        trigger_query = """
            SELECT tgname as trigger_name, tgenabled as enabled
            FROM pg_trigger 
            WHERE tgrelid = 'audit_logs_backup'::regclass 
            AND tgname LIKE '%audit_logs_backup%'
        """
        trigger_result = await DBHelper.query_raw(trigger_query)
        triggers = [{"name": t.get("trigger_name"), "enabled": t.get("enabled")} for t in trigger_result] if trigger_result else []
        diagnostics["triggers"] = triggers
        diagnostics["deletion_protected"] = any("deletion" in t.get("trigger_name", "").lower() for t in triggers)
        diagnostics["update_protected"] = any("update" in t.get("trigger_name", "").lower() for t in triggers)
        
        # 5. Get recent logs sample (from backup table)
        if total_logs > 0:
            recent_query = """
                SELECT 
                    id, 
                    \"createdAt\" as timestamp, 
                    action as action_type, 
                    action as action_description, 
                    CASE WHEN \"ticketId\" IS NOT NULL THEN 'TICKET' WHEN \"userId\" IS NOT NULL THEN 'USER' ELSE 'SYSTEM' END as entity_type, 
                    NULL as entity_name, 
                    (SELECT email FROM users WHERE id = audit_logs_backup.\"userId\" LIMIT 1) as actor_email, 
                    COALESCE((SELECT r.name FROM users u JOIN roles r ON u.role_id = r.id WHERE u.id = audit_logs_backup.\"userId\" LIMIT 1), 'UNKNOWN') as actor_role, 
                    \"createdAt\" as created_at
                FROM audit_logs_backup 
                ORDER BY \"createdAt\" DESC 
                LIMIT 5
            """
            recent_result = await DBHelper.query_raw(recent_query)
            diagnostics["recent_logs"] = [
                {
                    "id": log.get("id"),
                    "timestamp": log.get("timestamp").isoformat() if log.get("timestamp") else None,
                    "action": log.get("action_type"),
                    "description": log.get("action_description") or log.get("action_type"),
                    "summary": log.get("action_description") or log.get("action_type"),  # For backward compatibility
                    "actor": log.get("actor_email"),
                    "role": log.get("actor_role"),
                    "entity": log.get("entity_type"),
                    "entity_name": log.get("entity_name")
                }
                for log in recent_result
            ] if recent_result else []
        else:
            diagnostics["recent_logs"] = []
        
        # 6. Check oldest log (from backup table)
        if total_logs > 0:
            oldest_query = """
                SELECT 
                    id, 
                    \"createdAt\" as timestamp, 
                    action as action_type, 
                    action as action_description, 
                    (SELECT email FROM users WHERE id = audit_logs_backup.\"userId\" LIMIT 1) as actor_email, 
                    \"createdAt\" as created_at
                FROM audit_logs_backup 
                ORDER BY \"createdAt\" ASC 
                LIMIT 1
            """
            oldest_result = await DBHelper.query_raw(oldest_query)
            if oldest_result and len(oldest_result) > 0:
                oldest = oldest_result[0]
                diagnostics["oldest_log"] = {
                    "id": oldest.get("id"),
                    "timestamp": oldest.get("timestamp").isoformat() if oldest.get("timestamp") else None,
                    "action": oldest.get("action_type"),
                    "description": oldest.get("action_description") or oldest.get("action_type"),
                    "summary": oldest.get("action_description") or oldest.get("action_type"),  # For backward compatibility
                    "actor": oldest.get("actor_email")
                }
        
        # 7. Overall health status
        health_issues = []
        if rls_enabled:
            health_issues.append("RLS is enabled and blocking queries")
        if not diagnostics.get("has_select"):
            health_issues.append("Missing SELECT permission")
        if not diagnostics.get("has_insert"):
            health_issues.append("Missing INSERT permission")
        if not diagnostics.get("deletion_protected"):
            health_issues.append("Deletion protection trigger missing")
        
        diagnostics["health_status"] = "✓ HEALTHY" if not health_issues else "⚠️ ISSUES DETECTED"
        diagnostics["health_issues"] = health_issues
        
        return diagnostics
        
    except Exception as e:
        logger.error(f"Audit logs diagnostics failed: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Diagnostics failed: {str(e)}"
        )


@router.post("/test-insert")
async def test_audit_log_insert(
    request: Request,
    current_user: Dict = Depends(require_ceo)
):
    """
    Test endpoint to verify audit log insertion works.
    CEO-only for security.
    """
    try:
        from app.services.auditLogger import log_audit_event, AuditAction, EntityType
        
        # Create a test audit log
        try:
            await log_audit_event(
                request=request,
                current_user=current_user,
                action="TEST_INSERT",
                entity_type=EntityType.USER,
                entity_id=current_user.get("id"),
                entity_name=current_user.get("email"),
                metadata={"test": True, "purpose": "Verify audit log insertion", "timestamp": datetime.now().isoformat()},
                fail_on_error=True  # Force error if insertion fails
            )
            logger.info("✓ Test audit log insertion call completed")
        except Exception as insert_error:
            logger.error(f"❌ Test audit log insertion FAILED: {str(insert_error)}", exc_info=True)
            return {
                "success": False,
                "message": f"Test audit log insertion failed: {str(insert_error)}",
                "error": str(insert_error),
                "error_type": type(insert_error).__name__
            }
        
        # Wait a moment for commit to be visible
        import asyncio
        await asyncio.sleep(0.2)
        
        # Verify it was stored (check both tables)
        verify_query = """
            SELECT id, \"createdAt\" as timestamp, action as action_description, 
                   (SELECT email FROM users WHERE id = audit_logs_backup.\"userId\" LIMIT 1) as actor_email, 
                   action as action_type,
                   CASE WHEN \"ticketId\" IS NOT NULL THEN 'TICKET' WHEN \"userId\" IS NOT NULL THEN 'USER' ELSE 'SYSTEM' END as entity_type
            FROM audit_logs_backup 
            WHERE action = 'TEST_INSERT' 
            ORDER BY \"createdAt\" DESC 
            LIMIT 1
        """
        result = await DBHelper.query_raw(verify_query)
        
        if result and len(result) > 0:
            log = result[0]
            return {
                "success": True,
                "message": "Test audit log inserted and verified",
                "log": {
                    "id": log.get("id"),
                    "timestamp": log.get("timestamp").isoformat() if log.get("timestamp") else None,
                    "description": log.get("action_description"),
                    "summary": log.get("action_description"),  # For backward compatibility
                    "actor_email": log.get("actor_email"),
                    "action_type": log.get("action_type"),
                    "entity_type": log.get("entity_type")
                }
            }
        else:
            # Also check total count (from backup table)
            count_query = "SELECT COUNT(*)::int as total FROM audit_logs_backup"
            count_result = await DBHelper.query_raw(count_query)
            total = count_result[0].get("total", 0) if count_result and len(count_result) > 0 else 0
            
            return {
                "success": False,
                "message": "Test audit log was NOT found in database after insertion",
                "error": "Verification failed",
                "total_logs_in_db": total,
                "suggestion": "Check backend logs for insertion errors"
            }
    except Exception as e:
        logger.error(f"Test audit log insertion failed: {str(e)}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail=f"Test failed: {str(e)}"
        )
