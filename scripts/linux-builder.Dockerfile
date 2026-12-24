FROM ubuntu:22.04
ENV PATH=/root/.cargo/bin:$PATH CARGO_BUILD_JOBS=5
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential curl ca-certificates file pkg-config libssl-dev libwebkit2gtk-4.1-dev \
    libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf xz-utils xvfb xauth \
    fonts-dejavu-core dbus-x11 xdg-utils python3 && rm -rf /var/lib/apt/lists/* && useradd -m tester
RUN curl -fsSL --retry 3 https://nodejs.org/dist/v24.14.0/node-v24.14.0-linux-arm64.tar.xz -o /tmp/node.tar.xz && \
    echo 'e7adfca03d9173276114a6f2219df1a7d25e1bfd6bbd771d3f839118a2053094  /tmp/node.tar.xz' | sha256sum -c - && \
    tar -xJf /tmp/node.tar.xz --strip-components=1 -C /usr/local && rm /tmp/node.tar.xz
RUN curl -fsSL --retry 3 https://static.rust-lang.org/rustup/archive/1.29.4/aarch64-unknown-linux-gnu/rustup-init -o /tmp/rustup-init && \
    echo '62688ed6e38d7331725d3d7d6029811188350be85d74f07f6edf22929a8a9125  /tmp/rustup-init' | sha256sum -c - && \
    chmod +x /tmp/rustup-init && /tmp/rustup-init -y --profile minimal --component clippy --default-toolchain 1.100.1 && rm /tmp/rustup-init
WORKDIR /code
