FROM node:22-alpine
WORKDIR /app

RUN apk add --no-cache ffmpeg python3 py3-pip

COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY . .

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["sh", "-c", "npm run migrate && node server.js"]
