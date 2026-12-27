@echo off
rem Starts the whole system in Podman and opens it in the browser.
cd /d "%~dp0"
rem The script starts Podman itself, and restarts it if it has stopped answering.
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
