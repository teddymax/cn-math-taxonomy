FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/app/data \
    PORT=8099
COPY server.mjs ./
COPY static ./static
EXPOSE 8099
CMD ["node", "server.mjs"]
