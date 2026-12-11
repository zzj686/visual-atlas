@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

set PORT=8765
set PY=

rem 依次找一个能用的 Python：PATH 里的 python → 打包运行时
for %%P in (python.exe) do if not defined PY if exist "%%~$PATH:P" set PY=%%~$PATH:P
if not defined PY if exist "E:\dsh\dsh-home\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" set PY=E:\dsh\dsh-home\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe

if not defined PY (
  echo.
  echo 没找到 Python，手机就没法通过局域网看。
  echo 两个替代办法：
  echo   1^) 直接把整个文件夹拷进手机，用支持 file:// 的浏览器打开 index.html
  echo   2^) 用线上版 https://zzj686.github.io/visual-atlas/ 并"添加到主屏幕"
  echo.
  pause
  exit /b 1
)

rem 拿本机局域网地址
set IP=
for /f "tokens=2 delims=:" %%A in ('ipconfig ^| findstr /c:"IPv4"') do (
  set CAND=%%A
  set CAND=!CAND: =!
  if not defined IP if not "!CAND:~0,8!"=="127.0.0" set IP=!CAND!
)

echo.
echo ==========================================
echo   视觉素材库 · 局域网共享
echo ==========================================
echo.
if defined IP (
  echo   手机连同一个 Wi-Fi，浏览器打开：
  echo.
  echo       http://!IP!:%PORT%/
  echo.
) else (
  echo   没读到局域网 IP，先用 http://localhost:%PORT%/ 在本机看。
  echo.
)
echo   注意：
echo   - 这个地址只在电脑开着、这个窗口没关时可用
echo   - 通过它打开时"添加到主屏幕"的离线缓存不会生效
echo   - 按 Ctrl+C 停止
echo.
echo ==========================================
echo.

"%PY%" -m http.server %PORT% --bind 0.0.0.0

echo.
echo 服务已停止。
pause
