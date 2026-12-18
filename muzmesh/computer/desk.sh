#!/bin/bash
# What can be done on the screen. Used by both the agent and the app.
export DISPLAY=:1
case "$1" in
  screenshot) maim -u ;;
  click)  xdotool mousemove "$2" "$3" click "${4:-1}" ;;
  double) xdotool mousemove "$2" "$3" click --repeat 2 1 ;;
  type)   printf '%s' "$2" | xdotool type --clearmodifiers --delay 12 --file - ;;
  key)    xdotool key --clearmodifiers -- "$2" ;;
  scroll) # desk scroll up|down [steps]
          button=5; [[ "$2" == up ]] && button=4
          xdotool click --repeat "${3:-3}" "$button" ;;
  browser)
          # The container is the boundary; Chromium's own sandbox needs privileges it lacks here.
          setsid chromium --no-sandbox --no-first-run --no-default-browser-check \
            --password-store=basic --start-maximized "${2:-about:blank}" >/dev/null 2>&1 & ;;
  *) echo "usage: desk screenshot|click X Y|double X Y|type TEXT|key NAME|scroll up|down|browser URL" >&2; exit 2 ;;
esac
