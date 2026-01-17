"""
Rate limiting middleware using SlowAPI
"""
from slowapi import Limiter
from slowapi.util import get_remote_address

# Create rate limiter instance
# Uses client IP address as the key
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=["200/minute"],
    storage_uri="memory://",  # In-memory storage (could be Redis in production)
    strategy="fixed-window"
)

