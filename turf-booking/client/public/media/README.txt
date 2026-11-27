Gallery photos/videos go in the gallery/ subfolder (media/gallery/). Drop files
there and refresh the Gallery page - see gallery/README.txt for instructions.

The files below are used by the intro/login screens (not the Gallery page):

Put your videos in this folder:

  broll.mp4        Intro + login background. Loops behind both screens.
  login-poster.jpg Shown while broll.mp4 loads.
  login-bgm.m4a    Background music for the intro + login screens.

The intro and login background use broll.mp4. The turf selection page has no video.
login.mp4 / login1.mp4 are no longer referenced by the app.
The music toggle starts off (browsers block unmuted autoplay); a click turns it
on and the choice is remembered in localStorage. To use an MP3 instead, drop it
here and change LOGIN_BGM at the top of client/src/App.jsx.

Replace a file without touching code by keeping the same name. If you change
the names, update LOGIN_VIDEO / LOGIN_POSTER at the top of client/src/App.jsx.

Tips: MP4 (H.264), 1080p or smaller, 5-30 seconds, ideally under 15 MB. Sound is
ignored (videos are muted so browsers allow autoplay). If a file is missing, an
animated football background is shown instead.

Shrink a big video (run in Terminal, needs ffmpeg):
  ffmpeg -i myvideo.mp4 -vf scale=1920:-2 -an -c:v libx264 -crf 28 -preset slow -movflags +faststart broll.mp4
