# Muzmesh mini computer: a small Linux desktop one agent owns. Free software only.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates chromium fonts-dejavu fonts-liberation fonts-noto-cjk fonts-noto-color-emoji \
      xvfb xauth openbox xterm pcmanfm mousepad xdotool maim curl git python3 sudo procps \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m -s /bin/bash agent \
 && echo "agent ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/agent
COPY start.sh /usr/local/bin/mm-start
COPY desk.sh /usr/local/bin/desk
RUN chmod 755 /usr/local/bin/mm-start /usr/local/bin/desk
USER agent
WORKDIR /home/agent
ENV DISPLAY=:1
CMD ["mm-start"]
