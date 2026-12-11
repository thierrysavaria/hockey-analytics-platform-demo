@echo off
cd /d "%~dp0"
echo Starting the demo at http://localhost:8000/  (close this window to stop it)
start "" http://localhost:8000/
python -m http.server 8000
