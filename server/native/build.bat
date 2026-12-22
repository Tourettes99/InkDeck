@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
cl /utf-8 /nologo /O2 /EHsc /std:c++17 "%~dp0adaptive_epaper.cpp" /Fo"%~dp0adaptive_epaper.obj" /Fe"%~dp0adaptive_epaper.exe"
set ERR=%ERRORLEVEL%
if exist "%~dp0adaptive_epaper.obj" del /q "%~dp0adaptive_epaper.obj"
exit /b %ERR%
