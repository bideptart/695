FROM python:3.12-slim

WORKDIR /app

# System deps for Silero VAD (torch) and audio processing
RUN apt-get update && apt-get install -y --no-install-recommends \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8002

# Default: run health API. Override CMD to run the agent worker.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8002"]
