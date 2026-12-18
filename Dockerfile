FROM node:22-alpine
LABEL org.opencontainers.image.title="pinheat" \
      org.opencontainers.image.description="Command-line Google Maps rank checker for local SEO" \
      org.opencontainers.image.url="https://pinheat.com" \
      org.opencontainers.image.documentation="https://pinheat.com/docs/api" \
      org.opencontainers.image.source="https://github.com/pinheat/cli" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY package.json cli.js run.js LICENSE ./
RUN chmod 755 cli.js && ln -s /app/cli.js /usr/local/bin/pinheat
USER node
ENTRYPOINT ["pinheat"]
CMD ["--help"]
