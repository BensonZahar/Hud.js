@echo off
if "%~1"=="" (echo Drag a video file onto this .bat & pause & exit /b)
where ffmpeg >nul 2>nul || (winget install -e --id Gyan.FFmpeg & echo Close this window and drag the video again & pause & exit /b)
ffmpeg -y -i "%~1" -an -vf "scale=-2:'min(720,ih)',fps=30" -c:v libx264 -preset slow -crf 30 -pix_fmt yuv420p -movflags +faststart "%~dpn1_bg.mp4"
pause
