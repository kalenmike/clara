# syntax=docker/dockerfile:1.7

# A disposable Debian desktop machine for testing Clara onboarding.
#
# `pnpm task sandbox start` builds and runs it with an empty build context.
# Nothing from Clara and no developer toolchain belongs in this image: the
# point is to run the real installer on a machine that has never seen Clara.

FROM debian:13

ENV DEBIAN_FRONTEND=noninteractive

# WebKitGTK and the appindicator are what the raw `clara-desktop` binary from a
# test release links against. BusyBox serves the mounted dev registry.
RUN apt-get update && apt-get install -y --no-install-recommends \
      busybox \
      ca-certificates \
      curl \
      dbus \
      dbus-user-session \
      desktop-file-utils \
      firefox-esr \
      fonts-dejavu-core \
      fonts-noto-color-emoji \
      git \
      gtk-update-icon-cache \
      iproute2 \
      less \
      libayatana-appindicator3-1 \
      libgl1-mesa-dri \
      libnss-systemd \
      libpam-systemd \
      libwebkit2gtk-4.1-0 \
      nano \
      openssl \
      procps \
      sudo \
      systemd \
      systemd-sysv \
      xdg-utils \
    && rm -rf /var/lib/apt/lists/*

# Match the host user so the mounted X cookie stays readable at mode 0600.
ARG SANDBOX_UID=1000
ARG SANDBOX_GID=1000
RUN (getent group "${SANDBOX_GID}" || groupadd --gid "${SANDBOX_GID}" dev) \
    && useradd --create-home --shell /bin/bash --uid "${SANDBOX_UID}" --gid "${SANDBOX_GID}" dev \
    && echo 'dev ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/dev \
    && chmod 0440 /etc/sudoers.d/dev \
    && mkdir -p /var/lib/systemd/linger \
    && touch /var/lib/systemd/linger/dev

# systemd must not cover or clear /tmp, where the host X socket is mounted.
RUN ln -s /dev/null /etc/tmpfiles.d/x11.conf \
    && ln -s /dev/null /etc/tmpfiles.d/tmp.conf \
    && systemctl mask tmp.mount getty.target console-getty.service \
         systemd-udevd.service systemd-firstboot.service \
    && systemctl set-default multi-user.target

# `release test` replaces dist/dev-registry by renaming it, so the host's `dist`
# is mounted and this link is resolved again on every request.
RUN mkdir -p /srv/clara-dev-registry \
    && ln -s /mnt/clara-dist/dev-registry/v1 /srv/clara-dev-registry/v1

# Enabled by `pnpm task sandbox start` when the dev registry URL is loopback.
COPY <<'EOF' /etc/systemd/system/clara-dev-registry.service
[Unit]
Description=Mounted Clara dev registry

[Service]
EnvironmentFile=/etc/clara-dev-registry.env
ExecStart=/usr/bin/busybox httpd -f -p ${LISTEN} -h /srv/clara-dev-registry
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF

ENV container=docker
# Containers have no FUSE, so AppImages extract themselves instead of mounting.
ENV APPIMAGE_EXTRACT_AND_RUN=1
# Mesa asks the host X server for its GPU driver, which the container cannot use.
# With the proprietary NVIDIA driver WebKit then maps a window it never paints.
ENV LIBGL_ALWAYS_SOFTWARE=1
ENV XDG_RUNTIME_DIR=/run/user/${SANDBOX_UID}
ENV DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/${SANDBOX_UID}/bus
ENV LANG=C.UTF-8

STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
