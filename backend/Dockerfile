FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.js room-store.js moderation.js server.js ./
EXPOSE 3000
CMD ["node", "index.js"]
