@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
    py -3 -m pc_helper --lan %*
) else (
    python -m pc_helper --lan %*
)
if errorlevel 1 (
    echo.
    echo De helper is gestopt. Controleer of Python 3 is geinstalleerd en lees de fout hierboven.
)
pause
