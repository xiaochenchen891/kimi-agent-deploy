FROM swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build

# 生产阶段：只保留构建产物和生产依赖
FROM swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
# 只安装生产依赖并清理缓存，减小镜像体积
RUN npm ci --omit=dev && npm cache clean --force

# 复制前端静态资源和后端 bundle
COPY --from=builder /app/dist ./dist

EXPOSE 3000
CMD ["npm", "start"]
