FROM node:22-alpine
# The scrapers shell out to curl (see scraper/http.js).
RUN apk add --no-cache curl
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
ENV NODE_ENV=production PORT=5000
CMD ["node", "index.js"]
