FROM node:22-alpine
WORKDIR /app
COPY server.js ./server.js
RUN mkdir -p /data && chown node:node /data
ENV PORT=3000
ENV DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 3000
USER node
CMD ["node", "server.js"]
