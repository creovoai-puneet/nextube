# NEXTUBE Backend (Node 22 + SQLite) Docker image
# Build context must be the repository root so database/schema.sql is included:
#   docker build -f backend/Dockerfile -t nextube-api .
FROM node:22-slim

WORKDIR /app

# Copy schema and backend source (zero external npm dependencies required)
COPY database ./database
COPY backend ./backend

WORKDIR /app/backend

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8787
ENV DB_PATH=/app/backend/data/nextube.sqlite
ENV ENABLE_PAID_SERVICES=false

RUN mkdir -p /app/backend/data /app/backend/uploads

EXPOSE 8787

CMD ["npm", "start"]
