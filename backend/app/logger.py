"""
Structured logging setup
"""
import logging
import sys
import os
from pathlib import Path
from typing import Any
from logging.handlers import RotatingFileHandler
from app.config import get_settings

settings = get_settings()

# Configure logging level
# Use INFO level even in development to reduce verbose DEBUG logs
# Set LOG_LEVEL environment variable to DEBUG if you need detailed debugging
log_level_str = os.getenv("LOG_LEVEL", "INFO").upper()
log_level = getattr(logging, log_level_str, logging.INFO)

# Create formatters
console_formatter = logging.Formatter(
    '%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

file_formatter = logging.Formatter(
    '%(asctime)s - %(name)s - %(levelname)s - [%(filename)s:%(lineno)d] - %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

# Console handler (always works)
console_handler = logging.StreamHandler(sys.stdout)
console_handler.setLevel(log_level)
console_handler.setFormatter(console_formatter)

# File handler with rotation (Cloud Run safe)
# CLOUD RUN: Use /tmp for writable storage (container filesystem is read-only)
# WINDOWS: Use system temp directory (C:\Users\...\AppData\Local\Temp)
file_handler = None
try:
    # Use platform-appropriate temp directory
    # On Linux/Cloud Run: /tmp/logs
    # On Windows: %TEMP%\task-manager-logs
    import tempfile
    import platform
    
    if platform.system() == "Windows":
        logs_dir = Path(tempfile.gettempdir()) / "task-manager-logs"
    else:
        logs_dir = Path("/tmp/logs")
    
    logs_dir.mkdir(exist_ok=True, parents=True)
    log_file = logs_dir / "app.log"
    
    file_handler = RotatingFileHandler(
        log_file,
        maxBytes=10 * 1024 * 1024,  # 10MB
        backupCount=5,
        encoding='utf-8'
    )
    file_handler.setLevel(log_level)
    file_handler.setFormatter(file_formatter)
except Exception as e:
    print(f"⚠️  WARNING: Could not create file handler: {e}. Logging to console only.", file=sys.stderr)
    file_handler = None

# Configure root logger
handlers = [console_handler]
if file_handler:
    handlers.append(file_handler)

logging.basicConfig(
    level=log_level,
    handlers=handlers,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

logger = logging.getLogger("task_manager")
if file_handler:
    logger.info(f"Logging initialized. Log file: {log_file}")
else:
    logger.info("Logging initialized (console only - file logging disabled)")

def get_logger(name: str) -> logging.Logger:
    """Get a logger instance with the given name"""
    return logging.getLogger(f"task_manager.{name}")

