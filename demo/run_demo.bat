@echo off
pushd "%~dp0.."
if not exist ".venv\Scripts\python.exe" goto missing
if not exist "demo\backend\artifacts\model.txt" goto missing
if not exist "demo\frontend\dist\index.html" goto missing
powershell -NoProfile -Command "Start-Job { for ($i=0; $i -lt 35; $i++) { try { Invoke-RestMethod 'http://localhost:8767/api/health' -TimeoutSec 1 | Out-Null; Start-Process 'http://localhost:8767/'; break } catch { Start-Sleep -Seconds 1 } } } | Out-Null; .\.venv\Scripts\python.exe -m uvicorn app:app --app-dir demo/backend --host 127.0.0.1 --port 8767"
popd
exit /b
:missing
echo Thieu moi truong, mo hinh hoac frontend. Xem demo\README.md de chuan bi.
pause
popd
exit /b 1
