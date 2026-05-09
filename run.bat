@echo off
setlocal enabledelayedexpansion

title NammaAction - Runner
color 0B
cls

echo ===================================================
echo     NAMMAACTION - SMART CIVIC INTELLIGENCE
echo ===================================================
echo.

:: Check for Node
node -v >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not found. Please install Node.js!
    pause
    exit /b 1
)

echo Select Mode:
echo 1. Full App (Backend + Frontend) - LAN mode
echo 2. Full App (Backend + Frontend) - TUNNEL mode
echo 3. Frontend Only - LAN mode
echo 4. Frontend Only - TUNNEL mode
echo 5. Install Dependencies
echo 6. Exit
echo.

set /p choice="Enter choice (1-6): "

if "%choice%"=="1" goto :start_all_lan
if "%choice%"=="2" goto :start_all_tunnel
if "%choice%"=="3" goto :start_fe_lan
if "%choice%"=="4" goto :start_fe_tunnel
if "%choice%"=="5" goto :install
if "%choice%"=="6" exit /b 0

:start_all_lan
echo Starting Backend...
start "NammaAction Backend" cmd /k "cd backend && python -m uvicorn main:app --reload --port 8000 --host 0.0.0.0"
echo Starting Frontend (LAN)...
cd frontend
call npx expo start --lan
pause
goto :eof

:start_all_tunnel
echo Starting Backend...
start "NammaAction Backend" cmd /k "cd backend && python -m uvicorn main:app --reload --port 8000 --host 0.0.0.0"
echo Starting Frontend (TUNNEL)...
cd frontend
call npx expo start --tunnel
pause
goto :eof

:start_fe_lan
cd frontend
call npx expo start --lan
pause
goto :eof

:start_fe_tunnel
cd frontend
call npx expo start --tunnel
pause
goto :eof

:install
echo [WAIT] Installing Backend deps...
cd backend
pip install -r requirements.txt
cd ..
echo [WAIT] Installing Frontend deps...
cd frontend
call npm install
cd ..
echo [OK] Done!
pause
goto :eof
