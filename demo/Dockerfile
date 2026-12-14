FROM node:24.19.0-bookworm-slim AS frontend
WORKDIR /build
COPY demo/frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY demo/frontend/ ./
RUN npm run build

FROM python:3.11-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY demo/backend/requirements.txt /tmp/demo-requirements.txt
RUN pip install --no-cache-dir -r /tmp/demo-requirements.txt
COPY src ./src
COPY demo/backend ./demo/backend
COPY demo/data ./demo/data
COPY results/report ./results/report
COPY --from=frontend /build/dist ./demo/frontend/dist
ENV DEMO_STATE_DIR=/state
RUN mkdir /state && chown 65532:65532 /state
USER 65532
EXPOSE 8000
HEALTHCHECK --interval=5s --start-period=20s CMD ["python","-c","from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/api/health',timeout=2).read()"]
CMD ["python","-m","uvicorn","app:app","--app-dir","demo/backend","--host","0.0.0.0","--port","8000"]
