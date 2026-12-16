# Demo image: builds the frontend, trains the report's V1 / LightGBM / seed 42 model
# from Base.csv during the build (the build fails if any metric differs from the
# report table), then serves API + web on port 8000.
#
#   copy Base.csv to data/raw/Base.csv, then from the repo root:
#   docker build -f demo/Dockerfile -t ds317-demo .
#   docker run --rm -p 8000:8000 ds317-demo     ->  http://localhost:8000

FROM node:24-slim AS web
WORKDIR /web
COPY demo/frontend/package.json demo/frontend/package-lock.json ./
RUN npm ci
COPY demo/frontend/ ./
RUN npm run build

FROM python:3.13-slim
# LightGBM needs the OpenMP runtime
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY demo/backend/requirements.txt demo/backend/requirements.txt
RUN pip install --no-cache-dir -r demo/backend/requirements.txt
COPY src/ src/
COPY supplement/ supplement/
COPY results/report/data_versions/bi_metrics.csv results/report/data_versions/bi_metrics.csv
COPY results/report/ccrw_e/ results/report/ccrw_e/
COPY results/report/eda/ results/report/eda/
COPY demo/backend/ demo/backend/
COPY demo/data/ demo/data/
COPY data/raw/Base.csv /tmp/Base.csv
RUN python demo/backend/train_model.py --data /tmp/Base.csv --threads 4 && rm /tmp/Base.csv
COPY --from=web /web/dist demo/frontend/dist
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app:app", "--app-dir", "demo/backend", "--host", "0.0.0.0", "--port", "8000"]
