@echo off
echo ================================================
echo  NammaAction - Fix Firewall (Run as Admin)
echo ================================================
echo.
echo Adding Windows Firewall rule for port 8001...
netsh advfirewall firewall delete rule name="NammaAction 8001" >nul 2>&1
netsh advfirewall firewall add rule name="NammaAction 8001" dir=in action=allow protocol=TCP localport=8001
if %errorlevel%==0 (
    echo [OK] Firewall rule added successfully!
    echo      The Android emulator and devices can now reach the backend.
) else (
    echo [FAIL] Could not add firewall rule.
    echo        Right-click fix_firewall.bat and choose "Run as administrator"
)
echo.
pause
