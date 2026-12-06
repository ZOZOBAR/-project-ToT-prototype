#!/bin/bash
# bean/back — double-click to run offline. Starts a tiny local server and opens Chrome.
cd "$(dirname "$0")"
PORT=8642
( sleep 1; open -a "Google Chrome" "http://localhost:$PORT" 2>/dev/null || open "http://localhost:$PORT" ) &
echo "bean/back is running at http://localhost:$PORT  —  close this window to stop."
python3 -m http.server $PORT
