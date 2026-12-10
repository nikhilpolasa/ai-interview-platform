# Operator must supply a reviewed official slim runtime repository@sha256 digest.
ARG BASE_IMAGE
FROM ${BASE_IMAGE} AS upstream
# Repack filesystem to avoid inheriting base image environment, user, volumes or entrypoint.
FROM scratch
COPY --from=upstream / /
ARG RUNTIME_VERSION
LABEL org.interview.runtime.version=${RUNTIME_VERSION}
ENV PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8
COPY --chmod=0555 javascript.cjs /opt/interview/entrypoint
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/opt/interview/entrypoint"]
CMD ["javascript"]
