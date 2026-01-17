"""
Database helper utilities for raw SQL queries
Provides a simple interface for executing queries with asyncpg
Includes automatic retry and connection recovery
"""
from typing import List, Dict, Any, Optional
from app.db import get_db, ensure_connection
from app.logger import logger
import asyncpg
import asyncio
import traceback

# Note: Prisma client can be initialized here if needed
# For now, we'll use raw SQL queries via asyncpg
prisma = None  # Placeholder for compatibility


class DBHelper:
    """
    Helper class for executing raw SQL queries.
    Uses asyncpg connection pool from app.db module.
    """
    
    @staticmethod
    async def query_raw(query: str, *args, _retry_count: int = 0) -> List[Dict[str, Any]]:
        """
        Execute a SELECT query and return results as list of dicts.
        Includes automatic retry and connection recovery on failure.
        
        Args:
            query: SQL query string with $1, $2, ... placeholders
            *args: Query parameters
            _retry_count: Internal parameter for tracking retries
            
        Returns:
            List of rows as dictionaries
        """
        pool = get_db()
        if pool is None:
            logger.error("Database pool not available for query_raw")
            # Try to recover connection
            if _retry_count < 2:
                logger.info("Attempting to recover database connection...")
                pool = await ensure_connection()
                if pool:
                    logger.info("Connection recovered, retrying query...")
                    return await DBHelper.query_raw(query, *args, _retry_count=_retry_count + 1)
            raise RuntimeError("Database connection not available")
        
        # Check pool status (debug only)
        try:
            pool_size = pool.get_size()
            pool_idle_size = pool.get_idle_size()
            logger.debug(f"Pool status: size={pool_size}, idle={pool_idle_size}")
        except Exception:
            pass  # Ignore pool status check errors
        
        try:
            async with pool.acquire() as conn:
                rows = await conn.fetch(query, *args)
                # Convert Record objects to dictionaries
                return [dict(row) for row in rows]
        except (asyncio.TimeoutError, TimeoutError) as e:
            error_msg = f"Database query timeout: {str(e) or 'Connection timeout'}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")  # Truncate long queries
            logger.error(f"Args: {args}")
            
            # Retry once on timeout
            if _retry_count < 1:
                logger.info("Retrying query after timeout...")
                await asyncio.sleep(1)  # Brief delay
                return await DBHelper.query_raw(query, *args, _retry_count=_retry_count + 1)
            
            raise RuntimeError(error_msg) from e
        except asyncpg.PostgresError as e:
            error_msg = f"PostgreSQL error: {str(e) or type(e).__name__}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            logger.error(f"Error code: {getattr(e, 'code', 'N/A')}")
            
            # Retry on connection errors
            error_code = getattr(e, 'code', '')
            if _retry_count < 1 and error_code in ('08000', '08003', '08006', '57P03'):
                logger.info("Connection error detected, attempting recovery...")
                pool = await ensure_connection()
                if pool:
                    return await DBHelper.query_raw(query, *args, _retry_count=_retry_count + 1)
            
            raise RuntimeError(error_msg) from e
        except OSError as e:
            # Network errors (like getaddrinfo failed)
            error_msg = f"Network error: {str(e)}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            
            # Retry on network errors
            if _retry_count < 2:
                logger.info(f"Network error, retry attempt {_retry_count + 1}/2...")
                await asyncio.sleep(2 * (_retry_count + 1))  # Exponential backoff
                pool = await ensure_connection()
                if pool:
                    return await DBHelper.query_raw(query, *args, _retry_count=_retry_count + 1)
            
            raise RuntimeError(error_msg) from e
        except Exception as e:
            # Check if this is a pool acquire timeout error (by error message or type name)
            error_str = str(e).lower()
            error_type = type(e).__name__
            if ('pool' in error_str and ('timeout' in error_str or 'acquire' in error_str)) or \
               'PoolAcquireTimeoutError' in error_type or \
               ('timeout' in error_str and 'connection' in error_str) or \
               'connection' in error_str.lower():
                error_msg = f"Database connection issue: {str(e) or 'Connection problem'}"
                logger.error(error_msg)
                logger.error(f"Query: {query[:200]}...")
                logger.error(f"Args: {args}")
                
                # Retry on connection issues
                if _retry_count < 2:
                    logger.info(f"Connection issue, retry attempt {_retry_count + 1}/2...")
                    await asyncio.sleep(2 * (_retry_count + 1))
                    pool = await ensure_connection()
                    if pool:
                        return await DBHelper.query_raw(query, *args, _retry_count=_retry_count + 1)
                
                raise RuntimeError(error_msg) from e
            
            error_msg = str(e) or f"{type(e).__name__}: No error message"
            logger.error(f"Database query error: {error_msg}")
            logger.error(f"Error type: {type(e).__name__}")
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise RuntimeError(f"Database error: {error_msg}") from e
    
    @staticmethod
    async def execute_raw(query: str, *args) -> str:
        """
        Execute an INSERT/UPDATE/DELETE query.
        
        Args:
            query: SQL query string with $1, $2, ... placeholders
            *args: Query parameters
            
        Returns:
            Status string from database (e.g., "INSERT 0 1")
        """
        pool = get_db()
        if pool is None:
            logger.error("Database pool not available for execute_raw")
            raise RuntimeError("Database connection not available")
        
        try:
            async with pool.acquire() as conn:
                # CRITICAL: Use explicit transaction to ensure commit
                # asyncpg's execute() auto-commits, but we'll use explicit transaction for audit logs
                async with conn.transaction():
                    result = await conn.execute(query, *args)
                    # Verify the result indicates success
                    if result and "INSERT" in result:
                        # Extract row count from result (e.g., "INSERT 0 1" means 1 row inserted)
                        logger.debug(f"Execute result: {result}")
                        # CRITICAL: Transaction auto-commits on exit, but verify
                        if "0 0" in result:
                            logger.warning(f"⚠️ INSERT returned 0 rows inserted: {result}")
                    elif result and "UPDATE" in result:
                        logger.debug(f"Execute result: {result}")
                    # Transaction commits automatically when exiting the context
                return result
        except (asyncio.TimeoutError, TimeoutError) as e:
            error_msg = f"Database execute timeout: {str(e) or 'Connection timeout'}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            raise RuntimeError(error_msg) from e
        except asyncpg.PostgresError as e:
            error_msg = f"PostgreSQL error: {str(e) or type(e).__name__}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            logger.error(f"Error code: {getattr(e, 'code', 'N/A')}")
            raise RuntimeError(error_msg) from e
        except Exception as e:
            # Check if this is a pool acquire timeout error (by error message or type name)
            # In newer asyncpg versions, pool timeouts may raise asyncio.TimeoutError or generic exceptions
            error_str = str(e).lower()
            error_type = type(e).__name__
            if ('pool' in error_str and ('timeout' in error_str or 'acquire' in error_str)) or \
               'PoolAcquireTimeoutError' in error_type or \
               ('timeout' in error_str and 'connection' in error_str):
                error_msg = f"Database connection pool exhausted: {str(e) or 'No available connections'}"
                logger.error(error_msg)
                logger.error(f"Query: {query[:200]}...")
                logger.error(f"Args: {args}")
                raise RuntimeError(error_msg) from e
            error_msg = str(e) or f"{type(e).__name__}: No error message"
            logger.error(f"Database execute error: {error_msg}")
            logger.error(f"Error type: {type(e).__name__}")
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise RuntimeError(f"Database error: {error_msg}") from e
    
    @staticmethod
    async def fetchval(query: str, *args) -> Any:
        """
        Execute a query and return a single value.
        
        Args:
            query: SQL query string with $1, $2, ... placeholders
            *args: Query parameters
            
        Returns:
            Single value from the first column of the first row
        """
        pool = get_db()
        if pool is None:
            logger.error("Database pool not available for fetchval")
            raise RuntimeError("Database connection not available")
        
        try:
            async with pool.acquire() as conn:
                result = await conn.fetchval(query, *args)
                return result
        except (asyncio.TimeoutError, TimeoutError) as e:
            error_msg = f"Database fetchval timeout: {str(e) or 'Connection timeout'}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            raise RuntimeError(error_msg) from e
        except asyncpg.PostgresError as e:
            error_msg = f"PostgreSQL error: {str(e) or type(e).__name__}"
            logger.error(error_msg)
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            logger.error(f"Error code: {getattr(e, 'code', 'N/A')}")
            raise RuntimeError(error_msg) from e
        except Exception as e:
            # Check if this is a pool acquire timeout error (by error message or type name)
            # In newer asyncpg versions, pool timeouts may raise asyncio.TimeoutError or generic exceptions
            error_str = str(e).lower()
            error_type = type(e).__name__
            if ('pool' in error_str and ('timeout' in error_str or 'acquire' in error_str)) or \
               'PoolAcquireTimeoutError' in error_type or \
               ('timeout' in error_str and 'connection' in error_str):
                error_msg = f"Database connection pool exhausted: {str(e) or 'No available connections'}"
                logger.error(error_msg)
                logger.error(f"Query: {query[:200]}...")
                logger.error(f"Args: {args}")
                raise RuntimeError(error_msg) from e
            error_msg = str(e) or f"{type(e).__name__}: No error message"
            logger.error(f"Database fetchval error: {error_msg}")
            logger.error(f"Error type: {type(e).__name__}")
            logger.error(f"Query: {query[:200]}...")
            logger.error(f"Args: {args}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise RuntimeError(f"Database error: {error_msg}") from e

