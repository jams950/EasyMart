# One image for every backend service and worker; docker-compose chooses the command.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ .
RUN useradd --create-home --uid 10001 app && mkdir -p /data/uploads && chown -R app /data /app
USER app
EXPOSE 8000
CMD ["uvicorn", "services.identity_service.main:app", "--host", "0.0.0.0", "--port", "8000"]
