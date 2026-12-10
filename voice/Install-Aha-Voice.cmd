@echo off
setlocal DisableDelayedExpansion

if not "%PROCESSOR_ARCHITECTURE%"=="AMD64" if not "%PROCESSOR_ARCHITEW6432%"=="AMD64" (
    echo This pack requires an x64 Windows PC.
    goto :failed
)
if not defined LOCALAPPDATA goto :failed
set "payload=%~dp0payload"
set "base=%LOCALAPPDATA%\Aha DSH Voice"

for %%F in (
    "aha_voice.exe"
    "onnxruntime.dll"
    "models\normal\bert.onnx"
    "models\normal\g2pW.onnx"
    "models\normal\g2p_en\encoder_model.onnx"
    "models\normal\g2p_en\decoder_model.onnx"
    "models\normal\t2s_fs_decoder.onnx"
    "models\normal\t2s_s_decoder.onnx"
    "models\normal\vits.onnx"
    "models\normal\reference.json"
    "models\normal\infer_params.json"
) do (
    if not exist "%payload%\%%~F" (
        echo A required file is missing: %%~F
        echo Extract the entire ZIP before running this installer.
        goto :failed
    )
    for %%I in ("%payload%\%%~F") do if %%~zI EQU 0 goto :failed
)
if not exist "%base%\" (
    mkdir "%base%" || goto :failed
)
mkdir "%base%\install.lock" 2>nul || (
    echo An Aha Voice installation is already in progress.
    goto :failed
)
set "stage=%base%\install.lock\payload"
set "backup=previous-%RANDOM%-%RANDOM%"

robocopy "%payload%" "%stage%" /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto :cleanup_failure
"%stage%\aha_voice.exe" --help >nul 2>&1
if errorlevel 1 goto :cleanup_failure

if not exist "%base%\current" goto :activate
if exist "%base%\%backup%" goto :cleanup_failure
ren "%base%\current" "%backup%" || (
    echo Quit DeepSeek Harness, then run this installer again.
    goto :cleanup_failure
)
:activate
move "%stage%" "%base%\current" >nul
if errorlevel 1 (
    if exist "%base%\%backup%" ren "%base%\%backup%" current
    goto :cleanup_failure
)
rmdir "%base%\install.lock"
echo Aha Voice is installed. Restart DeepSeek Harness to audition it in Aha Theme settings.
if /i not "%~1"=="--quiet" pause
exit /b 0

:cleanup_failure
rmdir /s /q "%base%\install.lock"
:failed
echo Aha Voice was not installed.
if /i not "%~1"=="--quiet" pause
exit /b 1
