FROM node:22-slim

WORKDIR /app

# Install server dependencies
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

# Install and build client
COPY client/package*.json ./client/
RUN npm --prefix client install --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["npm", "start"]
