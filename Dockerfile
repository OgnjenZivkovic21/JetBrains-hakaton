# Air Arena: one container with the Ktor relay + the built web pages.
# Deploy it on any host with HTTPS (Fly.io, Render, Railway, a VPS behind Caddy...) so players on
# different networks can join. Set PUBLIC_URL to the public address (the QR code uses it).
#
#   podman build -t air-arena .        (or docker build)
#   podman run -p 8080:8080 -e PUBLIC_URL=https://your-host air-arena

# 1) Web: type-check + Vite build into server/src/main/resources/static
FROM docker.io/library/node:22-alpine AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# 2) Server: Gradle distribution with the web build inside
FROM docker.io/library/eclipse-temurin:21-jdk AS server
WORKDIR /app
COPY gradlew settings.gradle.kts ./
COPY gradle gradle
COPY server server
COPY --from=web /app/server/src/main/resources/static server/src/main/resources/static
RUN ./gradlew :server:installDist --no-daemon -q

# 3) Runtime
FROM docker.io/library/eclipse-temurin:21-jre
COPY --from=server /app/server/build/install/server /app
ENV PORT=8080
EXPOSE 8080
CMD ["/app/bin/server"]
