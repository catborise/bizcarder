FROM node:22-alpine

# pg_dump/psql and bash needed for backup/restore scripts and Makefile commands
RUN apk add --no-cache postgresql18-client bash

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .

RUN mkdir -p uploads/branding backups logs && chown -R node:node /app
USER node

EXPOSE 5000
CMD ["npm", "start"]
