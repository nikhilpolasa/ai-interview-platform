ARG BASE_IMAGE
FROM ${BASE_IMAGE} AS upstream
FROM scratch
COPY --from=upstream / /
ARG RUNTIME_VERSION
LABEL org.interview.runtime.version=${RUNTIME_VERSION}
ENV PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8
COPY --chmod=0555 python.py /opt/interview/entrypoint
USER 65532:65532
WORKDIR /work
ENTRYPOINT ["/opt/interview/entrypoint"]
CMD ["python"]
