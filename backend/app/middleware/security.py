"""
Security middleware for FastAPI
Provides security headers and environment validation
"""
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response
from app.config import get_settings

settings = get_settings()


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """
    Middleware to add security headers to all responses.
    Cloud Run compatible - no .env file dependencies.
    
    IMPORTANT: Does NOT modify OPTIONS responses to avoid CORS interference.
    """
    
    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
        
        # Skip security headers for OPTIONS (CORS preflight) requests
        # This ensures CORS headers are not modified
        if request.method == "OPTIONS":
            return response
        
        # Add security headers for non-OPTIONS requests
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        
        # Only add HSTS in production
        if settings.is_production:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        
        return response


def validate_environment():
    """
    Validate environment configuration.
    
    This function is called on startup to ensure all required environment
    variables are present. The actual validation is done in app.config.get_settings()
    which will raise an exception if required variables are missing.
    
    This function exists for backward compatibility with main.py.
    """
    # Settings validation happens automatically when get_settings() is called
    # If required variables are missing, get_settings() will raise an exception
    # and the application will fail fast on startup
    try:
        settings = get_settings()
        # If we get here, validation passed
        return True
    except Exception as e:
        raise RuntimeError(f"Environment validation failed: {str(e)}")


