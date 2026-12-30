# Copy to deploy/Dockerfile. Build context: repository root.
# Pin both base images to exact versions (and ideally digests) in the real project.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx ng build --configuration production

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/<app-name>/browser /usr/share/nginx/html
EXPOSE 8080
USER 101
# Render runtime config from environment variables, then start nginx in the foreground.
CMD ["/bin/sh", "-c", "envsubst < /usr/share/nginx/html/config.template.json > /tmp/config.json && exec nginx -g 'daemon off;'"]
