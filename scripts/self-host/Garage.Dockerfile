FROM dxflrs/garage:v2.6.0 AS garage
FROM node:22-slim
COPY --from=garage /garage /garage
ENV RUST_BACKTRACE=1 RUST_LOG=garage=info
