FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN mkdir -p /src/api/internal/webui/dist && npm run build

FROM golang:1.26-alpine AS api
WORKDIR /src/api
COPY api/go.mod api/go.sum ./
RUN go mod download
COPY api/ ./
COPY --from=web /src/api/internal/webui/dist ./internal/webui/dist
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/agc ./cmd/agc

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata \
    && addgroup -S agc \
    && adduser -S -G agc -h /data agc \
    && mkdir -p /data \
    && chown agc:agc /data
COPY --from=api /out/agc /usr/local/bin/agc
USER agc
WORKDIR /data
ENV AGC_DATABASE=/data/agc.db
EXPOSE 8080 1883
VOLUME ["/data"]
ENTRYPOINT ["agc"]
