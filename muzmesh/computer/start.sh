#!/bin/bash
# Start the screen, the window manager and a browser, then stay up.
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 "$HOME"/.config/chromium/Singleton*
Xvfb :1 -screen 0 1280x800x24 -nolisten tcp &
for _ in $(seq 1 50); do xdotool getmouselocation >/dev/null 2>&1 && break; sleep 0.1; done
openbox &
desk browser about:blank
exec sleep infinity
