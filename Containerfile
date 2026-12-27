# The front end (Vite dev server). Built and started by scripts/app.ps1.
FROM docker.io/oven/bun:1-slim
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
EXPOSE 3000
CMD ["bun", "--bun", "node_modules/vite/bin/vite.js", "--port=3000", "--host=0.0.0.0", "--strictPort"]
