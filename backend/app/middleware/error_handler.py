"""
Error handling middleware
"""
from fastapi import Request, status
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.config import get_settings
from app.logger import logger

settings = get_settings()


async def error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Global error handler"""
    logger.error(
        f"Error occurred: {str(exc)}",
        extra={
            "error_message": str(exc),
            "url": str(request.url),
            "method": request.method,
            "client_ip": request.client.host if request.client else None,
        },
        exc_info=True
    )
    
    status_code = getattr(exc, "status_code", 500)
    message = str(exc) or "Internal server error"
    
    # Don't expose internal error details in production
    error_response = {
        "error": message if status_code < 500 or not settings.is_production else "Internal server error",
        "statusCode": status_code,
    }
    
    # Include stack trace only in development
    if not settings.is_production:
        error_response["details"] = str(exc)
    
    return JSONResponse(status_code=status_code, content=error_response)


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Handle validation errors"""
    errors = exc.errors()
    error_response = {
        "error": "Validation error",
        "errors": errors,
        "statusCode": 400,
    }
    return JSONResponse(status_code=400, content=error_response)


async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Handle HTTP exceptions"""
    # If detail is already a dict, use it directly; otherwise wrap it
    if isinstance(exc.detail, dict):
        content = {**exc.detail, "statusCode": exc.status_code}
    else:
        content = {"error": exc.detail, "statusCode": exc.status_code}
    
    return JSONResponse(
        status_code=exc.status_code,
        content=content
    )

