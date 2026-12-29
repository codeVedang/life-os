@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe goto missing
if not exist web\out\index.html goto missing
echo LIFE OS Personal Workspace
echo Open http://localhost:8000 and select Continue with Google.
echo Keep this window open. Press Ctrl+C to stop.
.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-access-log
if errorlevel 1 pause
exit /b
:missing
echo Follow the setup steps in README.md to install dependencies and build the website.
pause
