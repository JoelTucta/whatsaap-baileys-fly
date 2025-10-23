# Dockerfile para Fly.io
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --production

COPY . .

# Creamos carpeta auth_info (será montada por Fly si usas volumen)
RUN mkdir -p /app/auth_info

EXPOSE 3000
CMD ["node", "server.js"]
