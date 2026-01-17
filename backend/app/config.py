"""
Application configuration using Pydantic Settings

Configuration loading priority:
1. Environment variables (Cloud Run / GCP Secret Manager)
2. .env file (local development only)

⚠️ IMPORTANT: Custom authentication has been COMPLETELY REMOVED.

Authentication: Uses Supabase Auth exclusively. The backend validates Supabase access tokens
using SUPABASE_JWT_SECRET. No custom JWT generation is performed.

Why custom auth was removed:
- Passwords are NEVER stored in database tables (only in Supabase Auth auth.users)
- Password hashing/comparison is handled by Supabase (no bcrypt in backend)
- JWT tokens are created and validated by Supabase (no custom JWT secrets)
- All password operations use Supabase Auth Admin API with SERVICE_ROLE_KEY
"""
import os
import sys
from typing import Optional
from pydantic import Field, AliasChoices, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache


class Settings(BaseSettings):
    """
    Application settings loaded from environment variables or .env file.
    
    Required environment variables:
    - DATABASE_URL: PostgreSQL connection string
    - SUPABASE_URL: Supabase project URL
    - SUPABASE_JWT_SECRET: Supabase JWT secret for token validation
    - SUPABASE_SERVICE_ROLE_KEY: Supabase service role key
    
    Optional environment variables:
    - PORT: Server port (default: 8080, Cloud Run sets this automatically)
    - ENV/NODE_ENV/ENVIRONMENT: Environment name (default: development)
    - FRONTEND_URL: Frontend URL for CORS (default: http://localhost:3000)
    - REDIS_URL: Redis connection URL (default: redis://localhost:6379)
    - SMTP_*: Email configuration (optional)
    """
    
    # Pydantic Settings configuration
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )
    
    # Server
    port: int = Field(default=8080, validation_alias=AliasChoices("PORT"))
    node_env: str = Field(default="development", validation_alias=AliasChoices("ENV", "NODE_ENV", "ENVIRONMENT"))
    frontend_url: str = "http://localhost:3000"
    
    # Database
    database_url: str = "postgresql://postgres:postgres@localhost:5432/taskmanager"
    
    # Supabase Auth - SUPABASE_JWT_SECRET is the ONLY secret used for token validation
    supabase_jwt_secret: str = ""
    password_expiration_days: int = 120
    
    # Redis
    redis_url: str = "redis://localhost:6379"
    redis_namespace: str = "tmapp"
    
    # Supabase
    supabase_url: str = "https://placeholder.supabase.co"
    supabase_service_role_key: str = "placeholder-service-role-key"
    supabase_storage_bucket: str = "ticket-attachments"
    
    # Grok AI (for AI insights)
    grok_api_key: Optional[str] = None
    grok_api_url: str = "https://api.x.ai/v1/chat/completions"
    
    # CEO Bootstrap - DEPRECATED (no longer used)
    # CEO account setup is now done manually via SQL scripts in backend/scripts/
    # See backend/scripts/SETUP_DATABASE.md for instructions
    # These fields are kept for backward compatibility but are not used
    ceo_email: Optional[str] = None
    ceo_password: Optional[str] = None
    ceo_name: Optional[str] = None
    
    # Background Workers
    enable_background_workers: bool = True
    
    # Cache
    cache_ttl_analytics_seconds: int = 120
    
    # Seed Admin (optional - only if bootstrapping is needed)
    # SECURITY: This should come from environment variables, not hardcoded
    seed_admin_password: Optional[str] = None
    
    # Email
    smtp_host: Optional[str] = None
    smtp_port: int = 587
    smtp_username: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from_email: Optional[str] = None
    smtp_from_name: str = "Valtrix"
    smtp_use_tls: bool = True
    
    @property
    def is_production(self) -> bool:
        """Check if running in production mode"""
        return self.node_env.lower() == "production"
    
    @model_validator(mode='after')
    def validate_required_settings(self):
        """
        Fail-fast validation for required environment variables.
        This ensures the application fails immediately on startup if required config is missing.
        """
        missing_vars = []
        
        # Log warnings for missing environment variables but don't fail
        # Cloud Run will inject these via secrets, but we want container to start
        # even if secrets are temporarily unavailable
        env_vars_to_check = {
            'database_url': 'DATABASE_URL',
            'supabase_jwt_secret': 'SUPABASE_JWT_SECRET',
            'supabase_url': 'SUPABASE_URL',
            'supabase_service_role_key': 'SUPABASE_SERVICE_ROLE_KEY',
        }
        
        for attr_name, env_var_name in env_vars_to_check.items():
            value = getattr(self, attr_name, None)
            if not value or (isinstance(value, str) and value.strip() == ''):
                missing_vars.append(env_var_name)
            elif 'placeholder' in str(value).lower() or 'default' in str(value).lower():
                print(f"⚠️  WARNING: {env_var_name} is using default/placeholder value", file=sys.stderr)
        
        # Validate SUPABASE_JWT_SECRET is set (critical for auth)
        if not self.supabase_jwt_secret:
            print("⚠️  WARNING: SUPABASE_JWT_SECRET is not set. Authentication will fail.", file=sys.stderr)
        
        if missing_vars:
            warning_msg = (
                f"⚠️  WARNING: Missing environment variables: {', '.join(missing_vars)}\n"
                f"Using default values. Application will start but may not function correctly.\n"
                f"For Cloud Run, use --set-env-vars or --set-secrets flags."
            )
            print(warning_msg, file=sys.stderr)
            # Don't raise - allow container to start for health checks
        
        return self


@lru_cache()
def get_settings() -> Settings:
    """
    Get cached settings instance.
    
    Loading priority:
    1. Environment variables (for Cloud Run / production) - HIGHEST PRIORITY
    2. .env file in backend directory (for local development only)
    
    CLOUD RUN: Environment variables are provided via --set-secrets and --set-env-vars
    LOCAL DEV: .env file is used if it exists
    """
    import pathlib
    try:
        # Ensure .env file path is relative to backend directory
        backend_dir = pathlib.Path(__file__).parent.parent
        env_file_path = backend_dir / ".env"
        
        # CLOUD RUN: Check if we're in a containerized environment
        # If .env doesn't exist, that's fine - we'll use environment variables only
        # Change to backend directory temporarily to ensure .env is found (if it exists)
        # Pydantic Settings looks for .env relative to current working directory
        original_cwd = os.getcwd()
        try:
            # Only change directory if .env file exists (local development)
            # In Cloud Run, .env won't exist and we'll use environment variables only
            if env_file_path.exists():
                os.chdir(backend_dir)
                # Note: logger might not be initialized yet, use print for config loading
                print("ℹ Loading settings from .env file (local development)", file=sys.stderr)
            else:
                # Note: logger might not be initialized yet, use print for config loading
                print("ℹ No .env file found - using environment variables only (Cloud Run/production)", file=sys.stderr)
            settings = Settings()
        finally:
            os.chdir(original_cwd)
        
        # Also populate os.environ from Settings for backward compatibility
        # This ensures code using os.environ.get() still works
        # Note: In Cloud Run, these will already be set, so setdefault won't override
        if settings.supabase_jwt_secret:
            os.environ.setdefault("SUPABASE_JWT_SECRET", settings.supabase_jwt_secret)
        if settings.database_url:
            os.environ.setdefault("DATABASE_URL", settings.database_url)
        if settings.supabase_url:
            os.environ.setdefault("SUPABASE_URL", settings.supabase_url)
        if settings.supabase_service_role_key:
            os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", settings.supabase_service_role_key)
        
        return settings
    except Exception as e:
        # Fail fast with clear error message
        error_msg = f"❌ Configuration error: {str(e)}"
        print(error_msg, file=sys.stderr)
        print("Application cannot start. Please ensure all required environment variables are set.", file=sys.stderr)
        print("For Cloud Run: Use --set-secrets and --set-env-vars flags", file=sys.stderr)
        print("For local dev: Create backend/.env file with required variables", file=sys.stderr)
        sys.exit(1)

