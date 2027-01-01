FROM node:24-alpine AS ui
WORKDIR /build
RUN npm install -g pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
RUN pnpm install --frozen-lockfile
COPY frontend ./frontend
COPY shared ./shared
COPY extension ./extension
COPY scripts/build-extension.mjs ./scripts/build-extension.mjs
RUN pnpm build

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DATA_DIR=/app/data
COPY backend/requirements.lock ./backend/requirements.lock
RUN pip install --no-cache-dir -r backend/requirements.lock && useradd --create-home --uid 10001 resumeflow
COPY backend ./backend
COPY shared ./shared
COPY fixtures ./fixtures
COPY --from=ui /build/frontend/dist ./frontend/dist
COPY --from=ui /build/extension/dist ./extension/dist
RUN mkdir -p /app/data && chown -R resumeflow:resumeflow /app/data
USER resumeflow
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')"
CMD ["python", "-m", "uvicorn", "app.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000"]
