FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Rewrites to the API are fixed at build time, so API_URL must be known here.
ARG API_URL=http://api:5000
ARG SITE_URL=http://localhost
ENV API_URL=$API_URL SITE_URL=$SITE_URL NEXT_TELEMETRY_DISABLED=1
RUN npm run build
ENV NODE_ENV=production
CMD ["npm", "start"]
