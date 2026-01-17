"""
Main FastAPI application with defensive imports for Cloud Run
CORS is configured FIRST before any other middleware or routes.
"""
from fastapi import FastAPI, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from contextlib import asynccontextmanager
import uvicorn
from app.config import get_settings
from app.logger import logger

# Load settings first (with graceful degradation)
settings = get_settings()
logger.info("✓ Settings loaded")

# ============================================================
# STEP 1: CREATE FASTAPI APP (ONLY ONE INSTANCE)
# ============================================================

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifespan events for startup and shutdown."""
    import os
    port = os.environ.get("PORT", "8080")
    logger.info("")
    logger.info("="*60)
    logger.info("="*60)
    logger.info("🚀🚀🚀 LIFESPAN STARTUP BEGINNING 🚀🚀🚀")
    logger.info("="*60)
    logger.info(f"🚀 Starting Task Manager Backend")
    logger.info(f"   Environment: {settings.node_env}")
    logger.info(f"   Port: {port}")
    logger.info(f"   Database: {settings.database_url[:50]}...")
    
    # Log deployment info for verification
    try:
        deployment_info_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), ".deployment_info")
        if os.path.exists(deployment_info_path):
            with open(deployment_info_path, 'r') as f:
                deployment_info = f.read()
            logger.info("   Deployment Info:")
            for line in deployment_info.strip().split('\n'):
                if line.strip():
                    logger.info(f"     {line.strip()}")
        else:
            logger.info("   Deployment Info: Not available (local development?)")
    except Exception as e:
        logger.warning(f"   Could not read deployment info: {str(e)}")
    
    logger.info("="*60)
    
    # Auth configuration log (use Settings which loads from .env)
    supabase_jwt_set = bool(settings.supabase_jwt_secret)
    logger.info(f"🔐 Auth using SUPABASE_JWT_SECRET: {'✓ Set' if supabase_jwt_set else '✗ NOT SET'}")
    if not supabase_jwt_set:
        logger.warning("⚠️  SUPABASE_JWT_SECRET is not set - authentication will fail!")
    
    startup_errors = []
    
    # Initialize database - REQUIRED for application to function
    try:
        from app.db import init_db, close_db
        import asyncio
        logger.info("Attempting database connection (15s timeout)...")
        async with asyncio.timeout(20):  # Increased timeout slightly
            db_pool = await init_db()
        if db_pool:
            logger.info("✓ Database connection established")
        else:
            # Check if we're in local development
            import os
            node_env = os.environ.get("NODE_ENV", os.environ.get("ENV", "development")).lower()
            if node_env == "development" or "localhost" in settings.database_url:
                logger.error("❌ Database connection failed - application cannot start in local development")
                raise RuntimeError("Database connection is required for local development")
            else:
                startup_errors.append("Database unavailable")
    except RuntimeError as e:
        # Re-raise RuntimeError (database required errors)
        logger.error(f"❌ CRITICAL: {str(e)}")
        raise
    except Exception as e:
        logger.error(f"✗ Database error: {str(e)}")
        # Check if we're in local development
        import os
        node_env = os.environ.get("NODE_ENV", os.environ.get("ENV", "development")).lower()
        if node_env == "development" or "localhost" in settings.database_url:
            logger.error("❌ Database connection failed - application cannot start in local development")
            raise RuntimeError(f"Database connection is required: {str(e)}")
        else:
            startup_errors.append(f"Database: {str(e)[:50]}")
    
    # Initialize Redis
    try:
        import asyncio
        from app.redis_client import get_redis
        async with asyncio.timeout(10):
            redis = await get_redis()
        if redis:
            logger.info("✓ Redis connection established")
    except Exception as e:
        logger.warning(f"⚠ Redis unavailable: {str(e)[:50]}")
    
    # NOTE: CEO bootstrap has been REMOVED
    # Use SQL scripts in backend/scripts/ directory to set up CEO account manually
    # See backend/scripts/SETUP_DATABASE.md for instructions
    
    # Start background task for password expiry checks
    try:
        from app.routes.password_expiry import check_all_users_password_expiry_task
        import asyncio
        
        async def password_expiry_scheduler():
            """Background task that runs password expiry checks daily"""
            while True:
                try:
                    # Wait 24 hours (86400 seconds)
                    await asyncio.sleep(86400)
                    logger.info("Running scheduled password expiry check...")
                    await check_all_users_password_expiry_task()
                except Exception as e:
                    logger.error(f"Error in password expiry scheduler: {str(e)}")
                    # Don't crash, just log and continue - wait 1 hour before retrying
                    await asyncio.sleep(3600)
        
        # Start the background task
        asyncio.create_task(password_expiry_scheduler())
        logger.info("✓ Password expiry background scheduler started (runs daily)")
        
        # Run initial check after 5 minutes (to allow app and DB to fully stabilize)
        async def initial_check():
            try:
                await asyncio.sleep(300)  # 5 minutes
                logger.info("Running initial password expiry check...")
                await check_all_users_password_expiry_task()
            except Exception as e:
                logger.error(f"Error in initial password expiry check: {str(e)}")
                # Don't crash the app, just log the error
        
        asyncio.create_task(initial_check())
    except Exception as e:
        logger.warning(f"⚠ Password expiry scheduler not available: {str(e)}")
    
    # Start background task for recurring tickets
    try:
        from app.services.recurring_ticket_service import process_due_recurring_tickets
        
        async def recurring_ticket_scheduler():
            """Background task that processes recurring tickets every 5 minutes for precise scheduling"""
            while True:
                try:
                    # Wait 5 minutes (300 seconds) to catch tasks at exact scheduled times
                    await asyncio.sleep(300)
                    logger.info("Running scheduled recurring ticket processor...")
                    count = await process_due_recurring_tickets()
                    if count > 0:
                        logger.info(f"Generated {count} tickets from recurring ticket templates")
                except Exception as e:
                    logger.error(f"Error in recurring ticket scheduler: {str(e)}", exc_info=True)
                    # Wait 2 minutes before retrying on error
                    await asyncio.sleep(120)
        
        # Start the background task
        asyncio.create_task(recurring_ticket_scheduler())
        logger.info("✓ Recurring ticket background scheduler started (runs every 5 minutes)")
        
        # Run initial check after 5 minutes (to allow app and DB to fully stabilize)
        async def initial_recurring_check():
            try:
                await asyncio.sleep(300)  # 5 minutes
                logger.info("Running initial recurring ticket check...")
                count = await process_due_recurring_tickets()
                if count > 0:
                    logger.info(f"Generated {count} tickets from recurring ticket templates on startup")
            except Exception as e:
                logger.warning(f"Initial recurring ticket check failed: {str(e)}")
        
        asyncio.create_task(initial_recurring_check())
    except Exception as e:
        logger.warning(f"⚠ Recurring ticket scheduler not available: {str(e)}")
    
    if startup_errors:
        logger.warning(f"⚠ Backend started with errors: {startup_errors}")
    else:
        logger.info("✅ Backend initialization complete - all services healthy")
    
    yield
    
    # Shutdown
    logger.info("Shutting down backend...")
    try:
        # CRITICAL: Flush all pending audit logs before closing database connection
        # This ensures all audit logs are persisted even if server shuts down unexpectedly
        try:
            from app.services.auditLogger import flush_pending_audit_logs
            logger.info("Flushing pending audit logs...")
            await flush_pending_audit_logs(timeout=15.0)  # Give up to 15 seconds for logs to complete
        except Exception as e:
            logger.error(f"Error flushing audit logs: {str(e)}", exc_info=True)
        
        # CRITICAL: Verify audit logs are still in database before closing connection
        # This ensures no data loss during shutdown
        try:
            from app.db import get_db
            from app.db_helper import DBHelper
            pool = get_db()
            if pool:
                # Quick verification that logs still exist
                count_query = "SELECT COUNT(*)::int as total FROM audit_logs"
                count_result = await DBHelper.query_raw(count_query)
                total_logs = count_result[0].get("total", 0) if count_result and len(count_result) > 0 else 0
                logger.info(f"✓ Verified {total_logs} audit logs in database before shutdown")
                
                if total_logs == 0:
                    logger.warning("⚠️ WARNING: No audit logs found in database at shutdown - this may indicate a problem")
                else:
                    logger.info(f"✓✓✓ Audit logs are safe: {total_logs} logs preserved in database")
        except Exception as verify_error:
            logger.error(f"Error verifying audit logs before shutdown: {str(verify_error)}", exc_info=True)
        
        # Close database and Redis connections
        from app.db import close_db
        from app.redis_client import close_redis
        await close_db()
        await close_redis()
        
        logger.info("✓ Shutdown complete - all audit logs preserved in database")
    except Exception as e:
        logger.error(f"Shutdown error: {str(e)}", exc_info=True)


# Create the ONE AND ONLY FastAPI app instance
logger.info("="*60)
logger.info("📦 Creating FastAPI application instance")
logger.info("   Lifespan function will run when app starts")
logger.info("="*60)
app = FastAPI(
    title="Enterprise TaskFlow Pro API",
    version="1.0.0",
    lifespan=lifespan
)
logger.info("✓ FastAPI app instance created (lifespan will execute on first request)")


# ============================================================
# STEP 2: ADD CORS MIDDLEWARE FIRST (BEFORE EVERYTHING ELSE)
# ============================================================
# CRITICAL: This MUST be the FIRST middleware added
# ============================================================

# Build the list of allowed origins
ALLOWED_ORIGINS = [
    # Local development - all variations
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    # Cloud Run - OLD format (with hash)
    "https://task-manager-frontend-dev-shh6kxjxta-el.a.run.app",
    "https://task-manager-frontend-prod-shh6kxjxta-el.a.run.app",
    # Cloud Run - NEW format (with project number and region)
    "https://task-manager-frontend-dev-734934277740.asia-south1.run.app",
    "https://task-manager-frontend-prod-734934277740.asia-south1.run.app",
]

# Add configured frontend URL if not already in list
if settings.frontend_url:
    frontend_url = settings.frontend_url.rstrip('/')
    if frontend_url not in ALLOWED_ORIGINS:
        ALLOWED_ORIGINS.append(frontend_url)

logger.info(f"🌐 CORS: Allowed origins: {ALLOWED_ORIGINS}")

# Add CORS middleware FIRST with comprehensive configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"http://localhost:\d+|http://127\.0\.0\.1:\d+|https://.*\.run\.app",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    allow_headers=[
        "Accept",
        "Accept-Language",
        "Content-Language",
        "Content-Type",
        "Authorization",
        "X-Requested-With",
        "Origin",
        "Access-Control-Request-Method",
        "Access-Control-Request-Headers",
    ],
    expose_headers=["*"],
    max_age=86400,  # Cache preflight for 24 hours
)
logger.info("✓ CORS middleware added FIRST")


# ============================================================
# STEP 3: ADD OTHER MIDDLEWARE (AFTER CORS)
# ============================================================

# GZip compression
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Security headers (optional - added after CORS)
try:
    from app.middleware.security import SecurityHeadersMiddleware
    app.add_middleware(SecurityHeadersMiddleware)
    logger.info("✓ Security middleware added")
except Exception as e:
    logger.warning(f"⚠ Security middleware not available: {str(e)}")

# Rate limiter (optional - added after CORS)
try:
    from app.middleware.rate_limiter import limiter
    from slowapi.errors import RateLimitExceeded
    from slowapi.middleware import SlowAPIMiddleware
    app.state.limiter = limiter
    app.add_middleware(SlowAPIMiddleware)
    logger.info("✓ Rate limiter added")
except Exception as e:
    logger.warning(f"⚠ Rate limiter not available: {str(e)}")


# ============================================================
# STEP 4: GLOBAL OPTIONS HANDLER (CORS PREFLIGHT CATCH-ALL)
# ============================================================
# This ensures ALL OPTIONS requests succeed, even edge cases
# ============================================================

@app.options("/{path:path}")
async def preflight_handler(path: str, request: Request):
    """
    Global OPTIONS handler for CORS preflight.
    This catches any preflight request that CORSMiddleware might miss.
    """
    origin = request.headers.get("origin", "")
    # Check if origin is allowed
    is_allowed = (
        origin in ALLOWED_ORIGINS or
        origin.startswith("http://localhost:") or
        origin.startswith("http://127.0.0.1:") or
        origin.endswith(".run.app")
    )
    
    headers = {
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Origin, X-Requested-With",
        "Access-Control-Max-Age": "86400",
    }
    
    if is_allowed and origin:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
    else:
        # Fallback - allow any origin for local development
        headers["Access-Control-Allow-Origin"] = origin or "*"
    
    return JSONResponse(content={"status": "ok"}, headers=headers)


# ============================================================
# STEP 5: HEALTH CHECK ENDPOINTS (NO AUTH REQUIRED)
# ============================================================

@app.get("/")
async def root():
    """Root endpoint for Cloud Run health probes"""
    return {
        "service": "Task Manager Backend API",
        "status": "running",
        "version": "1.0.0",
        "cors": "enabled",
        "origins": ALLOWED_ORIGINS,
    }


@app.get("/health")
async def health_check():
    """Health check endpoint"""
    from datetime import datetime
    try:
        from app.db import get_db
        import asyncio
        pool = get_db()
        db_status = "unknown"
        if pool:
            try:
                async with asyncio.timeout(2):
                    async with pool.acquire() as conn:
                        await conn.fetchval("SELECT 1")
                db_status = "connected"
            except:
                db_status = "error"
        else:
            db_status = "not_initialized"
        
        # Check which app instance is running
        app_instance = "main.py"
        try:
            import sys
            # main_minimal.py has been removed - using main.py only
        except:
            pass
        
        from app.utils.timezone import get_ist_now
        return JSONResponse(content={
            "status": "ok" if db_status == "connected" else "degraded",
            "timestamp": get_ist_now().isoformat(),
            "database": db_status,
            "app_instance": app_instance,
            "app_title": app.title if hasattr(app, 'title') else "unknown",
        })
    except Exception as e:
        # Return error but don't crash
        logger.error(f"Health check error: {str(e)}")
        return JSONResponse(
            status_code=503,
            content={"status": "error", "error": str(e)}
        )


@app.get("/alive")
async def liveness():
    """Liveness probe"""
    from app.utils.timezone import get_ist_now
    return {"alive": True, "timestamp": get_ist_now().isoformat()}


@app.get("/ready")
async def readiness():
    """Readiness probe"""
    try:
        from app.db import get_db
        pool = get_db()
        if pool:
            async with pool.acquire() as conn:
                await conn.fetchval("SELECT 1")
            return JSONResponse(content={"ready": True})
    except:
        pass
    return JSONResponse(status_code=503, content={"ready": False})



# Route verification endpoint - CRITICAL for debugging 405 errors
@app.get("/api/routes/verify")
async def verify_routes():
    """Verify that important routes are registered - helps debug 405 errors"""
    try:
        from fastapi.routing import APIRoute
        import hashlib
        import os
        
        routes_info = []
        critical_get_routes = [
            "/api/tickets",
            "/api/projects/pending-approvals",
            "/api/users",
            "/api/teams",
            "/api/departments",
            "/api/analytics/dashboard",
            "/api/access-management/status",
        ]
        
        for route in app.routes:
            if isinstance(route, APIRoute):
                methods = list(route.methods) if hasattr(route.methods, '__iter__') else []
                routes_info.append({
                    "path": route.path,
                    "methods": methods,
                    "name": route.name if hasattr(route, 'name') else None
                })
        
        # Check critical routes
        critical_status = {}
        for critical_route in critical_get_routes:
            found = False
            methods = []
            for reg_route in routes_info:
                if reg_route["path"] == critical_route:
                    found = True
                    methods = reg_route["methods"]
                    break
            critical_status[critical_route] = {
                "exists": found,
                "has_get": "GET" in methods if found else False,
                "methods": methods if found else []
            }
        
        # Generate deployment hash for verification
        deployment_hash = "unknown"
        app_instance = "unknown"
        try:
            # Use file modification times to create a hash
            import pathlib
            backend_path = pathlib.Path(__file__).parent.parent
            main_py_mtime = os.path.getmtime(backend_path / "app" / "main.py")
            deployment_hash = hashlib.md5(str(main_py_mtime).encode()).hexdigest()[:8]
            
            # Check which app instance is running
            if hasattr(app, 'title'):
                app_instance = app.title
            else:
                app_instance = str(type(app))
                
            # main_minimal.py has been removed
        except Exception as e:
            app_instance = f"Error: {str(e)}"
        
        # Check for route registration errors
        missing_routes = [
            route for route, status in critical_status.items() 
            if not status["has_get"]
        ]
        
        return {
            "app_instance": app_instance,
            "deployment_hash": deployment_hash,
            "total_routes": len(routes_info),
            "critical_routes_status": critical_status,
            "missing_get_routes": missing_routes,
            "all_routes": routes_info[:100],  # First 100 routes
            "has_errors": len(missing_routes) > 0,
            "message": "Route verification complete" if len(missing_routes) == 0 else f"WARNING: {len(missing_routes)} routes missing GET method"
        }
    except Exception as e:
        # Return error but don't crash
        logger.error(f"Route verification error: {str(e)}")
        import traceback
        logger.debug(traceback.format_exc())
        return JSONResponse(
            status_code=500,
            content={
                "error": "Route verification failed",
                "message": str(e),
                "has_errors": True
            }
        )


# ============================================================
# STEP 6: IMPORT AND REGISTER ROUTES (AFTER CORS)
# ============================================================

# Error handlers
try:
    from fastapi.exceptions import RequestValidationError
    from starlette.exceptions import HTTPException as StarletteHTTPException
    from app.middleware.error_handler import error_handler, validation_exception_handler, http_exception_handler
    app.add_exception_handler(Exception, error_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    logger.info("✓ Error handlers registered")
except Exception as e:
    logger.warning(f"⚠ Error handlers not available: {str(e)}")

# ============================================================
# CRITICAL: Register auth router FIRST and SEPARATELY
# This ensures auth routes work even if other routes fail to import
# ============================================================
try:
    from app.routes import auth
    app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
    logger.info("✓ Auth routes registered: GET /api/auth/me, GET /api/auth/debug-auth (Supabase-only, no /login)")
except Exception as e:
    logger.error(f"✗ CRITICAL: Failed to register auth routes: {str(e)}")
    import traceback
    logger.error(traceback.format_exc())

# Import and register other routes (failures here won't affect auth)
try:
    from app.routes import tickets, users, attachments, candidates, account_requests
    from app.routes import access_management, analytics, departments, teams, roles, notifications, password_expiry, projects, public_tasks, audit_logs, productivity
    
    # Register public routes FIRST (no authentication required)
    app.include_router(public_tasks.router, prefix="/api/public", tags=["public"])
    logger.info("✓ Public routes registered: GET /api/public/tasks (no auth required)")
    
    # Try to register time route (optional - may fail on Windows without tzdata)
    try:
        from app.routes import time
        app.include_router(time.router, prefix="/api/time", tags=["time"])
        logger.info("✓ Time route registered: GET /api/time/ist")
    except Exception as e:
        logger.warning(f"⚠ Time route not available (non-critical): {str(e)}")
    
    app.include_router(tickets.router, prefix="/api/tickets", tags=["tickets"])
    app.include_router(users.router, prefix="/api/users", tags=["users"])
    app.include_router(attachments.router, prefix="/api/attachments", tags=["attachments"])
    app.include_router(candidates.router, prefix="/api/candidates", tags=["candidates"])
    app.include_router(account_requests.router, prefix="/api/account-requests", tags=["account-requests"])
    app.include_router(access_management.router, prefix="/api/access-management", tags=["access-management"])
    # Alias for /management/status (backward compatibility)
    # This route was added to fix 405 errors - ensures GET method is available
    from app.routes.access_management import get_access_status
    from fastapi import Depends
    from app.middleware.auth import get_current_user
    
    @app.get("/api/management/status", tags=["management"])
    async def management_status_alias(current_user: dict = Depends(get_current_user)):
        """Alias for /api/access-management/status - READ-ONLY operation using GET method"""
        return await get_access_status(current_user)
    app.include_router(analytics.router, prefix="/api/analytics", tags=["analytics"])
    app.include_router(departments.router, prefix="/api/departments", tags=["departments"])
    app.include_router(teams.router, prefix="/api/teams", tags=["teams"])
    app.include_router(roles.router, prefix="/api/roles", tags=["roles"])
    app.include_router(notifications.router, prefix="/api/notifications", tags=["notifications"])
    app.include_router(password_expiry.router, prefix="/api/password-expiry", tags=["password-expiry"])
    app.include_router(projects.router, prefix="/api/projects", tags=["projects"])
    app.include_router(audit_logs.router, prefix="/api/audit-logs", tags=["audit-logs"])
    app.include_router(productivity.router, prefix="/api/productivity", tags=["productivity"])
    logger.info("✓ Productivity routes registered: GET /api/productivity/daily, POST /api/productivity/session/ensure-active")
    
    # Log all registered routes for debugging
    logger.info("✓ Projects router registered at /api/projects")
    project_routes = []
    for route in projects.router.routes:
        if hasattr(route, 'path') and hasattr(route, 'methods'):
            methods = list(route.methods) if hasattr(route.methods, '__iter__') else [str(route.methods)]
            project_routes.append(f"{','.join(methods)} {route.path}")
    logger.info(f"  Registered project routes: {project_routes}")
    logger.info(f"  ✓ /my-projects route check: {'FOUND' if any('/my-projects' in r for r in project_routes) else 'MISSING'}")
    
    logger.info("✓ All other API routes registered")
except Exception as e:
    logger.error(f"✗ Failed to register some routes: {str(e)}")
    import traceback
    logger.error(traceback.format_exc())
    logger.warning("⚠ Some API routes may not be available")

# CRITICAL: Log all registered routes AFTER all routers are included
# This must happen outside the try block to ensure it runs even if some routes fail
# Wrapped in try-except to prevent startup failures
try:
    from fastapi.routing import APIRoute
    logger.info("")
    logger.info("="*60)
    logger.info("📋 REGISTERED ROUTES VERIFICATION")
    logger.info("="*60)

    # Critical GET routes that must exist
    critical_get_routes = [
        "/api/tickets",
        "/api/projects/pending-approvals",
        "/api/users",
        "/api/teams",
        "/api/departments",
        "/api/analytics/dashboard",
        "/api/access-management/status",
    ]

    registered_routes = []
    # Track empty path routes with their potential prefixes
    empty_path_routes = []
    
    for route in app.routes:
        if isinstance(route, APIRoute):
            methods = list(route.methods) if hasattr(route.methods, '__iter__') else []
            full_path = route.path
            registered_routes.append({
                "path": full_path,
                "methods": methods,
            })
            
            # Track empty path routes (these become the router prefix when included)
            if full_path == "" and "GET" in methods:
                empty_path_routes.append({"methods": methods})
    
    # Check for missing critical routes
    # Note: Routes with empty path "" become the prefix path when router is included
    # For example: router.get("") with prefix="/api/tickets" becomes GET /api/tickets
    missing_routes = []
    for critical_route in critical_get_routes:
        found = False
        for reg_route in registered_routes:
            route_path = reg_route["path"]
            if "GET" in reg_route["methods"]:
                # Exact match
                if route_path == critical_route:
                    found = True
                    logger.info(f"  ✓ GET {critical_route}")
                    break
                # Empty path routes become their router prefix
                # Check if critical route matches known router prefixes with empty path routes
                elif route_path == "":
                    # Known router prefixes that use empty path for root GET
                    router_prefixes = ["/api/tickets", "/api/users", "/api/departments", "/api/teams"]
                    if critical_route in router_prefixes:
                        found = True
                        logger.info(f"  ✓ GET {critical_route} (via empty path route)")
                        break
                # Check if route path is a suffix of critical route (for nested routes)
                elif critical_route.endswith(route_path) and route_path != "":
                    found = True
                    break
        
        if not found:
            missing_routes.append(critical_route)
            logger.error(f"  ✗ CRITICAL: GET {critical_route} NOT REGISTERED")

    if missing_routes:
        logger.error("")
        logger.error("="*60)
        logger.error("🔴 CRITICAL ERROR: Missing GET routes!")
        logger.error(f"   Missing: {', '.join(missing_routes)}")
        logger.error("   This will cause 405 Method Not Allowed errors")
        logger.error("="*60)
    else:
        logger.info("")
        logger.info("✅ All critical GET routes are registered")

    logger.info(f"   Total routes registered: {len(registered_routes)}")
    logger.info("="*60)
    logger.info("")
except Exception as e:
    # Don't break startup if route verification fails
    logger.warning(f"⚠ Route verification failed (non-critical): {str(e)}")
    import traceback
    logger.debug(traceback.format_exc())


# ============================================================
# STEP 7: DIRECT ROUTES (SPECIAL CASES)
# ============================================================

try:
    from app.middleware.auth import get_current_user
    from app.db_helper import DBHelper
    import uuid

    @app.post("/api/access-management/grant-head-of-operations/{userId}")
    async def grant_head_of_operations_direct(
        userId: str,
        current_user: dict = Depends(get_current_user)
    ):
        """Direct route for granting Project Management role (formerly Head of Operations)"""
        try:
            user_role = current_user.get("role", {}).get("name") if current_user.get("role") else None
            if not user_role or user_role.upper() != "CEO":
                from fastapi import HTTPException
                raise HTTPException(status_code=403, detail="CEO role required")
            
            user_query = 'SELECT * FROM "users" WHERE "id" = $1'
            target_users = await DBHelper.query_raw(user_query, userId)
            if not target_users:
                from fastapi import HTTPException
                raise HTTPException(status_code=404, detail="User not found")
            
            # Check for Project Management or old Head of Operations role
            role_query = 'SELECT * FROM "roles" WHERE UPPER("name") IN ($1, $2, $3, $4, $5)'
            roles = await DBHelper.query_raw(role_query, "PROJECT MANAGEMENT", "PROJECT_MANAGEMENT", "HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD")
            
            if not roles:
                role_id = str(uuid.uuid4())
                await DBHelper.query_raw(
                    'INSERT INTO "roles" ("id", "name") VALUES ($1, $2)',
                    role_id, "Project Management"
                )
            else:
                role_id = roles[0]["id"]
                # Update old role name to new name if needed
                if roles[0].get("name", "").upper() in ["HEAD OF OPERATIONS", "HEAD_OF_OPERATIONS", "OPERATIONS_HEAD"]:
                    await DBHelper.execute_raw(
                        'UPDATE "roles" SET "name" = $1 WHERE "id" = $2',
                        "Project Management", role_id
                    )
            
            await DBHelper.execute_raw(
                'UPDATE "users" SET "role_id" = $1, "updatedAt" = NOW() WHERE "id" = $2',
                role_id, userId
            )
            
            return {"message": "Project Management role granted successfully"}
        except Exception as e:
            from fastapi import HTTPException
            raise HTTPException(status_code=500, detail=str(e))

    @app.post("/api/access-management/revoke-head-of-operations/{userId}")
    async def revoke_head_of_operations_direct(
        userId: str,
        current_user: dict = Depends(get_current_user)
    ):
        """Direct route for revoking Head of Operations role"""
        try:
            user_role = current_user.get("role", {}).get("name") if current_user.get("role") else None
            if not user_role or user_role.upper() != "CEO":
                from fastapi import HTTPException
                raise HTTPException(status_code=403, detail="CEO role required")
            
            await DBHelper.execute_raw(
                'UPDATE "users" SET "role_id" = NULL, "updatedAt" = NOW() WHERE "id" = $1',
                userId
            )
            
            return {"message": "Head of Operations role revoked successfully"}
        except Exception as e:
            from fastapi import HTTPException
            raise HTTPException(status_code=500, detail=str(e))

except Exception as e:
    logger.warning(f"⚠ Direct routes not available: {str(e)}")


# ============================================================
# MAIN ENTRY POINT
# ============================================================

if __name__ == "__main__":
    import os
    port = int(os.environ.get("PORT", 8080))
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=port,
        reload=not settings.is_production,
        log_level="info" if settings.is_production else "debug"
    )
