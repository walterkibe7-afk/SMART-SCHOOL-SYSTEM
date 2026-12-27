@echo off
rem Starts the whole system in Podman and opens it in the browser.
cd /d "%~dp0"
rem Does nothing harmful if the Podman machine is already running.
podman machine start >nul 2>&1
podman info >nul 2>&1
if not errorlevel 1 goto run

rem After sleep or a network change the machine can say it is running but not answer.
echo Podman is not answering. Restarting its machine...
podman machine stop
podman machine start
podman info >nul 2>&1
if not errorlevel 1 goto run
echo.
echo Podman still cannot be reached. Run "wsl --shutdown" or restart the computer, then try again.
echo "wsl --shutdown" also closes any other Linux windows.
pause
exit /b 1

:run
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\app.ps1
if errorlevel 1 (
    echo.
    echo The system did not start. The error is shown above.
    pause
    exit /b 1
)
rem Give the front end a moment before opening it.
ping -n 4 127.0.0.1 >nul
start "" http://localhost:3000
