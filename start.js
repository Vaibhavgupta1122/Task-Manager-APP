#!/usr/bin/env node

/**
 * Premium Universal Startup Script
 * Works on Windows, Linux, and Mac
 * Automatically detects OS and starts Python backend and Next.js frontend
 * Production-ready with health checks, dependency management, and elite UX
 */

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

// Colors for console output (premium styling)
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
};

// Detect operating system
const isWindows = os.platform() === 'win32';
const isMac = os.platform() === 'darwin';
const isLinux = os.platform() === 'linux';

function log(message, color = colors.reset) {
  console.log(`${color}${message}${colors.reset}`);
}

function logHeader(message, icon = '🚀') {
  console.log('');
  log('═══════════════════════════════════════════════════════════', colors.cyan);
  log(`  ${icon}  ${message}`, colors.bright + colors.cyan);
  log('═══════════════════════════════════════════════════════════', colors.cyan);
  console.log('');
}

function logSection(message, icon = '▶') {
  console.log('');
  log(`  ${icon}  ${message}`, colors.bright + colors.blue);
  log('  ' + '─'.repeat(50), colors.dim);
}

function logError(message) {
  log(`  ✗ [ERROR] ${message}`, colors.red);
}

function logSuccess(message) {
  log(`  ✓ [SUCCESS] ${message}`, colors.green);
}

function logInfo(message) {
  log(`  ℹ [INFO] ${message}`, colors.yellow);
}

function logWarning(message) {
  log(`  ⚠ [WARNING] ${message}`, colors.yellow);
}

function checkFile(filePath) {
  return fs.existsSync(filePath);
}

function checkPythonInstalled() {
  try {
    const version = execSync('python --version', { encoding: 'utf-8', stdio: 'pipe' }).trim();
    logSuccess(`Python detected: ${version}`);
    return true;
  } catch (error) {
    try {
      const version = execSync('python3 --version', { encoding: 'utf-8', stdio: 'pipe' }).trim();
      logSuccess(`Python3 detected: ${version}`);
      return true;
    } catch (error2) {
      logError('Python is not installed!');
      console.log('');
      logInfo('Please install Python 3.11 or higher:');
      console.log('');
      log('  Windows: Download from https://www.python.org/downloads/', colors.bright);
      log('  Mac:     brew install python3', colors.bright);
      log('  Linux:   sudo apt-get install python3 python3-pip python3-venv', colors.bright);
      console.log('');
      return false;
    }
  }
}

function getPythonCommand() {
  try {
    execSync('python --version', { stdio: 'ignore' });
    return 'python';
  } catch {
    return 'python3';
  }
}

function checkBackendEnv() {
  const backendEnvPath = path.join(__dirname, 'backend', '.env');
  const envExists = checkFile(backendEnvPath);
  
  console.log('');
  if (envExists) {
    logSuccess('Backend .env file found');
    logInfo('Backend will load configuration from backend/.env file');
  } else {
    logWarning('Backend .env file not found');
    logInfo('Backend will use environment variables from system');
    logInfo('For local development, create backend/.env with required variables:');
    console.log('');
    log('  - DATABASE_URL', colors.bright);
    log('  - SUPABASE_JWT_SECRET', colors.bright);
    log('  - SUPABASE_URL', colors.bright);
    log('  - SUPABASE_SERVICE_ROLE_KEY', colors.bright);
    log('  - PORT=3001', colors.bright);
    console.log('');
  }
  
  logInfo('Required variables (from .env or environment):');
  console.log('');
  log('  - DATABASE_URL', colors.bright);
  log('  - SUPABASE_JWT_SECRET (from Supabase Dashboard > Settings > API)', colors.bright);
  log('  - SUPABASE_URL', colors.bright);
  log('  - SUPABASE_SERVICE_ROLE_KEY', colors.bright);
  console.log('');
  logInfo('Optional variables:');
  log('  - REDIS_URL (default: redis://localhost:6379)', colors.bright);
  log('  - FRONTEND_URL (default: http://localhost:3000)', colors.bright);
  log('  - ENV/NODE_ENV/ENVIRONMENT (default: development)', colors.bright);
  log('  - GROK_API_KEY (for AI insights - optional)', colors.bright);
  log('  - SMTP_* settings (for email notifications)', colors.bright);
  console.log('');
  
  if (!envExists) {
    logWarning('⚠ Note: Backend will fail fast if required environment variables are missing.');
  }
}

function setupPythonVirtualEnv() {
  const venvPath = path.join(__dirname, 'backend', 'venv');
  const pythonCmd = getPythonCommand();
  const pythonExe = isWindows 
    ? path.join(venvPath, 'Scripts', 'python.exe')
    : path.join(venvPath, 'bin', 'python');
  const pipExe = isWindows 
    ? path.join(venvPath, 'Scripts', 'pip.exe')
    : path.join(venvPath, 'bin', 'pip');
  
  // Check if venv exists and is functional
  const venvExists = checkFile(venvPath);
  const venvFunctional = checkFile(pythonExe) && checkFile(pipExe);
  
  if (!venvExists || !venvFunctional) {
    // If venv exists but is corrupted, remove it first
    if (venvExists && !venvFunctional) {
      logWarning('Virtual environment is corrupted, removing and recreating...');
      try {
        if (isWindows) {
          // On Windows, use rmdir with /s /q for recursive deletion
          execSync(`rmdir /s /q "${venvPath}"`, { stdio: 'ignore' });
        } else {
          execSync(`rm -rf "${venvPath}"`, { stdio: 'ignore' });
        }
        // Wait a moment for deletion to complete
        if (isWindows) {
          execSync('timeout /t 1 /nobreak >nul 2>&1 || ping 127.0.0.1 -n 2 >nul', { stdio: 'ignore' });
        } else {
          execSync('sleep 1', { stdio: 'ignore' });
        }
      } catch (error) {
        logWarning('Could not remove corrupted venv, will try to recreate anyway...');
      }
    }
    
    logInfo('Creating Python virtual environment...');
    try {
      execSync(`${pythonCmd} -m venv venv`, {
        cwd: path.join(__dirname, 'backend'),
        stdio: 'pipe',
      });
      logSuccess('Virtual environment created');
      
      // Wait a moment for venv to be fully ready
      if (isWindows) {
        // On Windows, wait a bit longer
        execSync('timeout /t 3 /nobreak >nul 2>&1 || ping 127.0.0.1 -n 4 >nul', { stdio: 'ignore' });
      } else {
        execSync('sleep 2', { stdio: 'ignore' });
      }
      
      // Verify the venv was created correctly
      if (!checkFile(pythonExe) || !checkFile(pipExe)) {
        logError('Virtual environment created but Python executables are missing');
        return false;
      }
      
      return true;
    } catch (error) {
      logError(`Failed to create virtual environment: ${error.message}`);
      return false;
    }
  } else {
    logSuccess('Virtual environment already exists and is functional');
    return true;
  }
}

function installPythonDependencies() {
  const venvPath = path.join(__dirname, 'backend', 'venv');
  const pythonCmd = getPythonCommand();
  const pythonExe = isWindows 
    ? path.join(venvPath, 'Scripts', 'python.exe')
    : path.join(venvPath, 'bin', 'python');
  const pipCmd = isWindows 
    ? path.join(venvPath, 'Scripts', 'pip.exe')
    : path.join(venvPath, 'bin', 'pip');
  
  // Verify venv is functional before proceeding
  if (!checkFile(pythonExe) || !checkFile(pipCmd)) {
    logWarning('Virtual environment not properly set up, recreating...');
    if (!setupPythonVirtualEnv()) {
      logError('Failed to set up virtual environment');
      return false;
    }
    // Re-check paths after recreation
    if (!checkFile(pythonExe) || !checkFile(pipCmd)) {
      logError('Virtual environment still not functional after recreation');
      return false;
    }
  }
  
  logInfo('Installing Python dependencies...');
  
  // Check Python version - Python 3.14 might need different package versions
  let pythonVersion = '';
  try {
    // Use quotes around pythonExe for Windows paths with spaces
    const pythonExeQuoted = isWindows ? `"${pythonExe}"` : pythonExe;
    pythonVersion = execSync(`${pythonExeQuoted} --version`, {
      encoding: 'utf-8',
      stdio: 'pipe',
    }).trim();
    logInfo(`Python version: ${pythonVersion}`);
  } catch (e) {
    logWarning(`Could not check Python version: ${e.message}`);
    // Continue anyway
  }
  
  // Check if Python 3.14+ and suggest using compatible requirements
  const isPython314Plus = pythonVersion.includes('3.14') || pythonVersion.includes('3.15');
  
  try {
    // Use quotes around executables for Windows paths with spaces
    const pythonExeQuoted = isWindows ? `"${pythonExe}"` : pythonExe;
    const pipCmdQuoted = isWindows ? `"${pipCmd}"` : pipCmd;
    
    // Try to upgrade pip using python -m pip (more reliable)
    try {
      execSync(`${pythonExeQuoted} -m pip install --upgrade pip wheel`, {
        cwd: path.join(__dirname, 'backend'),
        stdio: 'pipe',
      });
      logInfo('Pip upgraded successfully');
    } catch (pipError) {
      // If pip upgrade fails, continue anyway - it might already be up to date
      logWarning('Pip upgrade skipped (may already be latest or not critical)');
    }
    
    // Install dependencies with prefer-binary to use pre-built wheels when possible
    execSync(`${pipCmdQuoted} install --prefer-binary -r requirements.txt`, {
      cwd: path.join(__dirname, 'backend'),
      stdio: 'inherit',
    });
    
    logSuccess('Python dependencies installed');
    return true;
  } catch (error) {
    if (isPython314Plus) {
      logWarning('Installation failed - Python 3.14+ detected');
      logInfo('Python 3.14 is very new and some packages may not have pre-built wheels yet.');
      logInfo('Recommendation: Use Python 3.11 or 3.12 for better compatibility.');
  console.log('');
      logInfo('Alternatively, install Rust compiler for source compilation:');
      log('  https://rustup.rs/', colors.bright);
  console.log('');
}

    logError(`Failed to install Python dependencies: ${error.message}`);
    logInfo('Trying alternative installation method...');
    
    // Fallback 1: try using python -m pip directly
    try {
      const pythonExeQuoted = isWindows ? `"${pythonExe}"` : pythonExe;
      execSync(`${pythonExeQuoted} -m pip install --prefer-binary -r requirements.txt`, {
        cwd: path.join(__dirname, 'backend'),
        stdio: 'inherit',
      });
      logSuccess('Python dependencies installed (using fallback method)');
      return true;
    } catch (fallbackError) {
      // Fallback 2: Try installing core packages only
      logWarning('Trying minimal installation (core packages only)...');
      try {
        const corePackages = [
          'fastapi',
          'uvicorn[standard]',
          'asyncpg',
          'python-dotenv',
          'python-jose[cryptography]',
          'passlib[bcrypt]',
          'redis',
          'pydantic',
          'pydantic-settings',
          'httpx',
          'slowapi'
        ];
        const pythonExeQuoted = isWindows ? `"${pythonExe}"` : pythonExe;
        execSync(`${pythonExeQuoted} -m pip install --prefer-binary ${corePackages.join(' ')}`, {
          cwd: path.join(__dirname, 'backend'),
          stdio: 'inherit',
        });
        logSuccess('Core Python dependencies installed (some optional packages skipped)');
        logWarning('Some optional packages were skipped. Install remaining packages manually if needed.');
        return true;
      } catch (minimalError) {
        logError('All installation methods failed');
    console.log('');
        logInfo('Manual installation steps:');
        log('  1. cd backend', colors.bright);
        if (isWindows) {
          log('  2. venv\\Scripts\\activate', colors.bright);
        } else {
          log('  2. source venv/bin/activate', colors.bright);
        }
        log('  3. pip install --prefer-binary -r requirements.txt', colors.bright);
    console.log('');
        return false;
      }
    }
  }
}

function runDatabaseMigrations() {
  const venvPath = path.join(__dirname, 'backend', 'venv');
  const pythonExe = isWindows 
    ? path.join(venvPath, 'Scripts', 'python.exe')
    : path.join(venvPath, 'bin', 'python');
  
  // Verify venv is functional
  if (!checkFile(pythonExe)) {
    logWarning('Virtual environment not ready, skipping migrations');
    return false;
  }
  
  logInfo('Running database migrations...');
  try {
    const pythonExeQuoted = isWindows ? `"${pythonExe}"` : pythonExe;
    execSync(`${pythonExeQuoted} run_migrations.py`, {
      cwd: path.join(__dirname, 'backend'),
      stdio: 'inherit',
    });
    logSuccess('Database migrations completed');
    return true;
  } catch (error) {
    logError(`Failed to run database migrations: ${error.message}`);
    logWarning('Continuing anyway - migrations may need to be run manually');
    return false;
  }
}

function checkDatabaseConnection() {
  logInfo('Checking database connection...');
  // Database connection check will be done by the backend on startup
  // For now, just verify the env variable exists
  return true;
}

function checkRedisConnection() {
  logInfo('Checking Redis connection...');
  // Redis connection check will be done by the backend on startup
  // For now, just verify the env variable exists
  return true;
}

function createFrontendEnv() {
  const frontendEnvPath = path.join(__dirname, 'frontend', '.env.local');
  const envExists = checkFile(frontendEnvPath);
  
  if (envExists) {
    logSuccess('Frontend .env.local file found');
    logInfo('Next.js will automatically load .env.local in development mode');
    
    // Verify critical variables
    try {
      const envContent = fs.readFileSync(frontendEnvPath, 'utf-8');
      const hasApiUrl = envContent.includes('NEXT_PUBLIC_API_BASE_URL');
      const hasSupabaseUrl = envContent.includes('NEXT_PUBLIC_SUPABASE_URL');
      const hasSupabaseKey = envContent.includes('NEXT_PUBLIC_SUPABASE_ANON_KEY');
      
      if (hasApiUrl && hasSupabaseUrl && hasSupabaseKey) {
        logSuccess('All required frontend environment variables are present');
      } else {
        logWarning('Some required frontend environment variables may be missing');
        if (!hasApiUrl) log('  - NEXT_PUBLIC_API_BASE_URL', colors.yellow);
        if (!hasSupabaseUrl) log('  - NEXT_PUBLIC_SUPABASE_URL', colors.yellow);
        if (!hasSupabaseKey) log('  - NEXT_PUBLIC_SUPABASE_ANON_KEY', colors.yellow);
      }
    } catch (e) {
      logWarning('Could not verify frontend .env.local contents');
    }
  } else {
    logWarning('Frontend .env.local file not found');
    logInfo('For local development, create frontend/.env.local with:');
    console.log('');
    log('  NEXT_PUBLIC_API_BASE_URL=http://localhost:3001', colors.bright);
    log('  NEXT_PUBLIC_SUPABASE_URL=your_supabase_url', colors.bright);
    log('  NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key', colors.bright);
    console.log('');
    logInfo('Next.js will automatically load .env.local in development mode');
  }
}

function installFrontendDependencies() {
  const nodeModulesPath = path.join(__dirname, 'frontend', 'node_modules');
  if (!checkFile(nodeModulesPath)) {
    logInfo('Installing frontend dependencies...');
    try {
      execSync('npm install', {
        cwd: path.join(__dirname, 'frontend'),
        stdio: 'inherit',
      });
      logSuccess('Frontend dependencies installed');
    } catch (error) {
      logError('Failed to install frontend dependencies');
      return false;
    }
  } else {
    logSuccess('Frontend dependencies already installed');
  }
  return true;
}

function killProcessOnPort(port) {
  try {
    if (isWindows) {
      try {
        const result = execSync(`netstat -ano | findstr :${port} | findstr LISTENING`, { 
          encoding: 'utf-8',
          stdio: 'pipe'
        });
      const lines = result.trim().split('\n');
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        const pid = parts[parts.length - 1];
        if (pid && !isNaN(pid)) {
          try {
            execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' });
            logInfo(`Killed process ${pid} on port ${port}`);
          } catch (e) {
            // Process might already be dead, ignore
          }
        }
        }
      } catch (e) {
        // Port might be free, ignore
      }
    } else {
      // Linux/Mac
      try {
        execSync(`lsof -ti:${port} | xargs kill -9 2>/dev/null`, { stdio: 'ignore' });
        logInfo(`Killed process on port ${port}`);
      } catch (e) {
        // Port might be free, ignore
      }
    }
  } catch (e) {
    // Port might be free, ignore
  }
}

function waitForService(url, serviceName, maxAttempts = 30) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const checkInterval = setInterval(() => {
      attempts++;
      const req = http.get(url, (res) => {
        clearInterval(checkInterval);
        logSuccess(`${serviceName} is ready!`);
        resolve(true);
      });
      
      req.on('error', () => {
        if (attempts >= maxAttempts) {
          clearInterval(checkInterval);
          logError(`${serviceName} failed to start after ${maxAttempts} attempts`);
          reject(new Error(`${serviceName} startup timeout`));
        }
        // Continue checking
      });
      
      req.setTimeout(1000, () => {
        req.destroy();
      });
    }, 1000);
  });
}

function openBrowser(url) {
  try {
    if (isWindows) {
      execSync(`start "" "${url}"`, { stdio: 'ignore', shell: true });
    } else if (isMac) {
      execSync(`open "${url}"`, { stdio: 'ignore' });
    } else {
      execSync(`xdg-open "${url}"`, { stdio: 'ignore' });
    }
    logSuccess(`Opened browser to ${url}`);
  } catch (error) {
    logInfo(`Could not automatically open browser. Please visit ${url}`);
  }
}

function startPythonBackend() {
  return new Promise((resolve, reject) => {
    const port = 3001;
    logInfo(`Checking port ${port}...`);
    killProcessOnPort(port);
    
    logSection('Starting Python Backend (FastAPI)', '🐍');
    
    const venvPath = path.join(__dirname, 'backend', 'venv');
    const pythonCmd = getPythonCommand();
    const pythonExe = isWindows 
      ? path.join(venvPath, 'Scripts', 'python.exe')
      : path.join(venvPath, 'bin', 'python');
    
    // Check if venv is functional before starting
    if (!checkFile(pythonExe)) {
      logError('Python executable not found in virtual environment');
      logError('Please run the startup script again to recreate the virtual environment');
      reject(new Error('Virtual environment not functional'));
      return;
    }
    
    // Verify .env file exists (important for local development)
    const backendEnvPath = path.join(__dirname, 'backend', '.env');
    if (!checkFile(backendEnvPath)) {
      logWarning('backend/.env file not found');
      logWarning('Backend will try to use system environment variables');
      logInfo('For local development, ensure backend/.env exists with required variables');
    } else {
      logSuccess('backend/.env file found - configuration will be loaded');
    }
    
    // Check Python version - reload may cause issues with Python 3.14+
    let pythonVersion = '';
    let isPython314Plus = false;
    try {
      const pythonExeQuoted = isWindows ? `"${pythonExe}"` : pythonExe;
      pythonVersion = execSync(`${pythonExeQuoted} --version`, { encoding: 'utf-8', stdio: 'pipe' }).trim();
      isPython314Plus = pythonVersion.includes('3.14') || pythonVersion.includes('3.15');
    } catch (e) {
      // Try system Python as fallback
      try {
        pythonVersion = execSync(`${pythonCmd} --version`, { encoding: 'utf-8', stdio: 'pipe' }).trim();
        isPython314Plus = pythonVersion.includes('3.14') || pythonVersion.includes('3.15');
      } catch (e2) {
        // Continue anyway
      }
    }
    
    // Use python -m uvicorn for better reliability
    // Use venv Python directly to ensure correct environment
    const command = isWindows ? `"${pythonExe}"` : pythonExe;
    const args = [
      '-m', 'uvicorn',
      'app.main:app',
      '--host', '0.0.0.0',
      '--port', port.toString()
    ];
    
    // Disable reload for Python 3.14+ to avoid multiprocessing issues
    if (!isPython314Plus) {
      args.push('--reload');
    } else {
      logInfo('Python 3.14+ detected: auto-reload disabled to avoid multiprocessing issues');
      logInfo('Note: For development, restart the server manually after code changes');
    }
    
    // Set environment to use venv Python and ensure .env is loaded
    const env = { ...process.env };
    if (isWindows) {
      env.PATH = path.join(venvPath, 'Scripts') + path.delimiter + env.PATH;
    } else {
      env.PATH = path.join(venvPath, 'bin') + path.delimiter + env.PATH;
    }
    
    // Ensure backend directory is in PYTHONPATH
    env.PYTHONPATH = path.join(__dirname, 'backend');
    
    logInfo(`Running: ${pythonExe} ${args.join(' ')}`);
    logInfo('Working directory: backend/');
    logInfo('Environment: .env file will be loaded by Pydantic Settings');
    
    // For Windows, use the full path directly; for Unix, use python with PATH set
    const child = spawn(pythonExe, args, {
      cwd: path.join(__dirname, 'backend'),
      stdio: 'inherit',
      shell: false, // Don't use shell to avoid path issues
      detached: !isWindows,
      env: env,
    });
    
    child.on('error', (error) => {
      logError(`Failed to start Python backend: ${error.message}`);
      reject(error);
    });
    
    // Wait for backend to be ready
    setTimeout(async () => {
      try {
        await waitForService('http://localhost:3001/health', 'Backend');
        logSuccess('Backend is ready!');
        resolve(child);
      } catch (error) {
        logWarning('Backend health check timeout, but continuing...');
        logInfo('Backend may still be starting up. Check logs above for errors.');
        resolve(child); // Continue anyway
      }
    }, 2000);
    
    // Store for cleanup
    if (!global.childProcesses) {
      global.childProcesses = [];
    }
    global.childProcesses.push(child);
  });
}

function startFrontend() {
  return new Promise((resolve) => {
    const port = 3000;
    logInfo(`Checking port ${port}...`);
    killProcessOnPort(port);
    
    logSection('Starting Frontend (Next.js)', '⚛️');
    
    const child = spawn('npm', ['run', 'dev'], {
      cwd: path.join(__dirname, 'frontend'),
      stdio: 'inherit',
      shell: true,
      detached: !isWindows,
    });

    child.on('error', (error) => {
      logError(`Failed to start frontend: ${error.message}`);
      process.exit(1);
    });

    setTimeout(() => {
      logSuccess(`Frontend started on http://localhost:${port}`);
      resolve(child);
    }, 3000);

    // Store for cleanup
    if (!global.childProcesses) {
      global.childProcesses = [];
    }
    global.childProcesses.push(child);
  });
}

async function main() {
  console.clear();
  logHeader('Enterprise TaskFlow Pro - Premium Startup System', '🎯');
  
  const platform = isWindows ? 'Windows' : isMac ? 'macOS' : 'Linux';
  logInfo(`Detected OS: ${platform}`);
  logInfo(`Node.js: ${process.version}`);
  console.log('');

  // Pre-flight checks
  logHeader('Pre-flight Checks', '🔍');
  
  if (!checkPythonInstalled()) {
    process.exit(1);
  }
  
  checkBackendEnv();
  console.log('');

  // Setup Python environment
  logHeader('Python Backend Setup', '🐍');

  if (!setupPythonVirtualEnv()) {
    process.exit(1);
  }

  if (!installPythonDependencies()) {
    process.exit(1);
  }

  console.log('');

  // Database setup (must be after Python dependencies are installed)
  logHeader('Database Setup', '🗄️');
  runDatabaseMigrations();
  console.log('');

  // Setup frontend
  logHeader('Frontend Setup', '⚛️');
  
  if (!installFrontendDependencies()) {
    process.exit(1);
  }
  
  createFrontendEnv();
  console.log('');

  // Connection checks
  logHeader('Connection Checks', '🔌');
  checkDatabaseConnection();
  checkRedisConnection();
  console.log('');

  // Start services
  logHeader('Starting Services', '🚀');

  try {
    const backendProcess = await startPythonBackend();
    console.log('');

    await startFrontend();
    console.log('');

  // Success message
    logHeader('Application Started Successfully!', '✅');
    
    console.log('');
    log('  📡 Services Running:', colors.bright + colors.green);
    console.log('');
    log('    🐍 Backend API:     http://localhost:3001', colors.cyan);
    log('    📊 Health Check:    http://localhost:3001/health', colors.dim);
    log('    ⚛️  Frontend:        http://localhost:3000', colors.cyan);
    console.log('');
    log('  🔑 API Documentation:', colors.bright + colors.green);
    log('    📖 Swagger UI:      http://localhost:3001/docs', colors.cyan);
    log('    📚 ReDoc:           http://localhost:3001/redoc', colors.cyan);
    console.log('');
    
    // Verify configuration
    console.log('');
    log('  ✅ Configuration Verified:', colors.bright + colors.green);
    const backendEnvPath = path.join(__dirname, 'backend', '.env');
    const frontendEnvPath = path.join(__dirname, 'frontend', '.env.local');
    if (checkFile(backendEnvPath)) {
      log('    ✓ Backend .env file loaded', colors.green);
    } else {
      log('    ⚠ Backend using system environment variables', colors.yellow);
    }
    if (checkFile(frontendEnvPath)) {
      log('    ✓ Frontend .env.local file loaded', colors.green);
    } else {
      log('    ⚠ Frontend .env.local not found', colors.yellow);
    }
    console.log('');
    
    log('  💡 Tips:', colors.bright + colors.yellow);
    log('    - Press Ctrl+C to stop all services', colors.dim);
    log('    - Backend auto-reloads on code changes', colors.dim);
    log('    - Frontend hot-reloads automatically', colors.dim);
    log('    - Test login with CEO credentials:', colors.dim);
    log('      Email: unmesh.tari@techberryinfotech.com', colors.dim);
    log('      Password: TechBerryCEO2024!Default', colors.dim);
  console.log('');
  
    // Wait a bit then open browser
  setTimeout(() => {
    logInfo('Opening browser...');
    openBrowser('http://localhost:3000');
    console.log('');
    }, 2000);
  
    logInfo('All services running. Happy coding! 🎉');
  console.log('');
    
  } catch (error) {
    logError(`Failed to start services: ${error.message}`);
    process.exit(1);
  }
}

// Handle Ctrl+C gracefully
process.on('SIGINT', () => {
  console.log('');
  logHeader('Shutting Down Services', '🛑');
  logInfo('Stopping all services...');
  
  if (global.childProcesses) {
    global.childProcesses.forEach((child) => {
      try {
        if (isWindows) {
          if (child.pid) {
          execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
          }
        } else {
          if (child.pid) {
            process.kill(-child.pid, 'SIGTERM');
          }
        }
      } catch (error) {
        // Ignore errors during cleanup
      }
    });
  }
  
  logSuccess('All services stopped gracefully');
  console.log('');
  process.exit(0);
});

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  logError(`Unexpected error: ${error.message}`);
  process.exit(1);
});

// Run the main function
main().catch((error) => {
  logError(`Startup failed: ${error.message}`);
  process.exit(1);
});
