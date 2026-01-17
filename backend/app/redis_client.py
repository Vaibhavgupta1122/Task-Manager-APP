"""
Redis client management for Cloud Run
Provides connection pooling and graceful degradation
"""
import redis.asyncio as aioredis
from typing import Optional
from app.config import get_settings
from app.logger import logger

# Global Redis client
_redis: Optional[aioredis.Redis] = None

async def get_redis() -> Optional[aioredis.Redis]:
    """
    Get or create Redis client.
    Returns None if Redis is unavailable (graceful degradation for Cloud Run).
    """
    global _redis
    
    if _redis is not None:
        return _redis
    
    settings = get_settings()
    
    try:
        logger.info("Connecting to Redis...")
        _redis = await aioredis.from_url(
            settings.redis_url,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=5,
            socket_timeout=5,
            retry_on_timeout=True,
            max_connections=10
        )
        
        # Test connection
        await _redis.ping()
        logger.info("✓ Redis connection established")
        return _redis
        
    except Exception as e:
        logger.warning(f"Redis connection failed: {str(e)}")
        logger.warning("⚠ Continuing without Redis - caching will be disabled")
        _redis = None
        return None

async def close_redis():
    """
    Close Redis connection.
    Called on application shutdown via lifespan.
    """
    global _redis
    if _redis is not None:
        try:
            await _redis.close()
            logger.info("✓ Redis connection closed")
        except Exception as e:
            logger.error(f"Error closing Redis connection: {str(e)}")
        finally:
            _redis = None

def make_cache_key(prefix: str, *args) -> str:
    """
    Create a namespaced cache key.
    """
    settings = get_settings()
    namespace = settings.redis_namespace
    parts = [namespace, prefix] + [str(arg) for arg in args]
    return ":".join(parts)

