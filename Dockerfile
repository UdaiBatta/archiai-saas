# The whole service in one image: the API serves the built website too.
#   docker build -t archiai .
# Needs DATABASE_URL and SECRET_KEY at run time; listens on $PORT (8000).
FROM node:20-alpine AS site
WORKDIR /site
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# Empty: the site calls the API at its own address.
RUN VITE_API_URL= npm run build

FROM python:3.11-slim
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=site /site/dist ./site
RUN useradd --system app
USER app
ENV ENV=production PORT=8000 PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen(f\"http://127.0.0.1:{os.environ['PORT']}/api/health\")"]
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port $PORT"]
