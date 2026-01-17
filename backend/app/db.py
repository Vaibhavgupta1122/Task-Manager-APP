"""
Database connection management for Cloud Run
Uses asyncpg connection pool for PostgreSQL with retry logic
"""
import asyncpg
import asyncio
from typing import Optional
from app.config import get_settings
from app.logger import logger

# Global connection pool
_pool: Optional[asyncpg.Pool] = None
_connection_lock = asyncio.Lock()  # Lock for connection recovery

async def create_connection_pool_with_retry(max_retries=3, initial_delay=2):
    """
    Create database connection pool with exponential backoff retry logic.
    
    Args:
        max_retries: Maximum number of retry attempts
        initial_delay: Initial delay between retries (doubles each time)
    
    Returns:
        asyncpg.Pool or None if all retries fail
    """
    settings = get_settings()
    
    # Log database URL (masked for security)
    db_url_display = settings.database_url
    if "@" in db_url_display:
        parts = db_url_display.split("@")
        if len(parts) == 2:
            user_pass = parts[0].split("//")[-1]
            if ":" in user_pass:
                user, _ = user_pass.split(":", 1)
                db_url_display = db_url_display.replace(user_pass, f"{user}:***")
    
    for attempt in range(max_retries):
        try:
            logger.info(f"Database connection attempt {attempt + 1}/{max_retries}...")
            logger.info(f"   Database URL: {db_url_display}")
            
            # Create pool with optimized settings for unstable connections
            pool = await asyncpg.create_pool(
                settings.database_url,
                min_size=2,  # Minimum connections
                max_size=15,  # Reduced to avoid overwhelming the database
                command_timeout=45,  # Increased timeout for slow networks
                timeout=20,  # Increased connection establishment timeout
                max_queries=50000,  # Maximum queries per connection before recycling
                max_inactive_connection_lifetime=300,  # 5 minutes
                # Connection verification and keep-alive
                setup=lambda conn: conn.execute("SELECT 1"),  # Verify on acquire
                server_settings={
                    'application_name': 'task-manager-backend'
                }
            )
            logger.info("✓ Database connection pool created")
            
            # Test connection
            async with asyncio.timeout(5):
                async with pool.acquire() as conn:
                    result = await conn.fetchval("SELECT 1")
                    if result != 1:
                        await pool.close()
                        raise Exception("Database health check failed")
            
            logger.info("✓ Database health check passed")
            return pool
            
        except (asyncio.TimeoutError, asyncpg.PostgresError, OSError) as e:
            error_type = type(e).__name__
            logger.error(f"Database connection attempt {attempt + 1} failed: {error_type}: {str(e)}")
            
            if attempt < max_retries - 1:
                delay = initial_delay * (2 ** attempt)  # Exponential backoff
                logger.info(f"⏳ Retrying in {delay} seconds...")
                await asyncio.sleep(delay)
            else:
                logger.error(f"❌ All {max_retries} connection attempts failed")
                return None
        except Exception as e:
            logger.error(f"Unexpected error during connection: {type(e).__name__}: {str(e)}")
            if attempt < max_retries - 1:
                delay = initial_delay * (2 ** attempt)
                logger.info(f"⏳ Retrying in {delay} seconds...")
                await asyncio.sleep(delay)
            else:
                return None
    
    return None


async def init_db():
    """
    Initialize database connection pool with retry logic.
    Called on application startup via lifespan.
    
    CLOUD RUN CRITICAL:
    - Has timeout to prevent startup hanging
    - Fails gracefully if database unavailable
    - Allows app to start in degraded mode
    """
    global _pool
    settings = get_settings()
    
    try:
        logger.info("Connecting to database (60s total timeout with retries)...")
        
        # Wrap in timeout to prevent hanging - max 60 seconds total (allows 3 retries)
        async with asyncio.timeout(60):
            _pool = await create_connection_pool_with_retry(max_retries=3, initial_delay=2)
        
        if _pool is None:
            raise RuntimeError("Failed to create database connection pool after retries")
        
        return _pool
        
    except asyncio.TimeoutError:
        logger.error("Database connection timed out after 20s")
        # Check if we're in local development - fail fast if so
        import os
        node_env = os.environ.get("NODE_ENV", os.environ.get("ENV", "development")).lower()
        if node_env == "development" or "localhost" in settings.database_url:
            logger.error("❌ Database connection failed in local development - application cannot start")
            logger.error(f"   Database URL: {settings.database_url[:50]}...")
            logger.error("   Please ensure:")
            logger.error("   1. PostgreSQL is running")
            logger.error("   2. DATABASE_URL in .env is correct")
            logger.error("   3. Database is accessible from this machine")
            raise RuntimeError("Database connection required for local development")
        else:
            logger.warning("⚠ Starting without database - service will be degraded (Cloud Run mode)")
            _pool = None
            return None
    except Exception as e:
        logger.error(f"Failed to initialize database: {str(e)}")
        # Check if we're in local development - fail fast if so
        import os
        node_env = os.environ.get("NODE_ENV", os.environ.get("ENV", "development")).lower()
        if node_env == "development" or "localhost" in settings.database_url:
            logger.error("❌ Database connection failed in local development - application cannot start")
            logger.error(f"   Database URL: {settings.database_url[:50]}...")
            logger.error(f"   Error: {str(e)}")
            logger.error("   Please ensure:")
            logger.error("   1. PostgreSQL is running")
            logger.error("   2. DATABASE_URL in .env is correct")
            logger.error("   3. Database is accessible from this machine")
            raise RuntimeError(f"Database connection required for local development: {str(e)}")
        else:
            logger.warning("⚠ Starting without database - service will be degraded (Cloud Run mode)")
            _pool = None
            return None

async def ensure_connection() -> Optional[asyncpg.Pool]:
    """
    Ensure database connection is healthy, attempt recovery if needed.
    This is called automatically when connection issues are detected.
    
    Returns:
        Connection pool or None if recovery fails
    """
    global _pool
    
    # If pool exists, test it
    if _pool is not None:
        try:
            async with asyncio.timeout(3):
                async with _pool.acquire() as conn:
                    await conn.fetchval("SELECT 1")
            return _pool  # Pool is healthy
        except Exception as e:
            logger.warning(f"Database pool health check failed: {str(e)}")
            logger.info("Attempting to recover database connection...")
    
    # Try to recover connection
    async with _connection_lock:
        # Double-check after acquiring lock
        if _pool is not None:
            try:
                async with asyncio.timeout(3):
                    async with _pool.acquire() as conn:
                        await conn.fetchval("SELECT 1")
                return _pool
            except:
                pass
        
        # Close existing pool if any
        if _pool is not None:
            try:
                await _pool.close()
            except:
                pass
            _pool = None
        
        # Try to recreate pool
        try:
            logger.info("Recreating database connection pool...")
            _pool = await create_connection_pool_with_retry(max_retries=2, initial_delay=1)
            if _pool:
                logger.info("✓ Database connection recovered successfully")
            return _pool
        except Exception as e:
            logger.error(f"Failed to recover database connection: {str(e)}")
            return None


def get_db() -> Optional[asyncpg.Pool]:
    """
    Get the database connection pool.
    Returns None if pool is not initialized (graceful degradation for Cloud Run).
    
    Note: This is synchronous. For connection recovery, use ensure_connection()
    """
    if _pool is None:
        logger.warning("Database pool not initialized")
    return _pool

async def close_db():
    """
    Close database connection pool.
    Called on application shutdown via lifespan.
    
    CRITICAL: This waits for all pending operations to complete before closing.
    """
    global _pool
    if _pool is not None:
        try:
            # Wait for all connections in the pool to finish their current operations
            # This ensures audit logs and other operations complete before shutdown
            logger.info("Waiting for database operations to complete...")
            
            # Give connections time to finish (max 5 seconds)
            # asyncpg pool.close() already waits for active connections, but we'll be explicit
            import asyncio
            await asyncio.sleep(0.5)  # Brief pause to allow pending operations to start
            
            # Close the pool (this waits for active connections to finish)
            await _pool.close()
            logger.info("✓ Database connection pool closed")
        except Exception as e:
            logger.error(f"Error closing database pool: {str(e)}")
        finally:
            _pool = None

