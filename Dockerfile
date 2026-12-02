# Image de production : le site (React) est compilé, puis servi par le serveur Python (FastAPI) sur un seul port.
FROM node:22-alpine AS site
WORKDIR /site
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ ./backend/
COPY --from=site /site/dist ./frontend/dist
ENV HOTEL_DATA_DIR=/tmp/hotel PYTHONUNBUFFERED=1
WORKDIR /app/backend
# Render fournit le port dans la variable PORT
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips=*"]
