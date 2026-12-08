# Build from the repository root: docker build -f crates/relay/Dockerfile .
FROM rust:1-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p evo-pet-relay

FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && apt-get clean \
    && useradd --system --uid 10001 --home-dir /data evo-pet \
    && mkdir -p /data && chown evo-pet /data
COPY --from=build /src/target/release/evo-pet-relay /usr/local/bin/evo-pet-relay
USER evo-pet
VOLUME /data
ENV EVO_PET_BIND=0.0.0.0:8080 \
    EVO_PET_DATABASE_URL=sqlite:///data/evo-pet.db?mode=rwc
EXPOSE 8080
ENTRYPOINT ["evo-pet-relay"]
CMD ["serve"]
