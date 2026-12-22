@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
cl /utf-8 /nologo /O2 /EHsc /std:c++17 "%~dp0manga_gen.cpp" /Fo"%~dp0manga_gen.obj" /Fe"%~dp0manga_gen.exe"
set ERR=%ERRORLEVEL%
if exist "%~dp0manga_gen.obj" del /q "%~dp0manga_gen.obj"
exit /b %ERR%
