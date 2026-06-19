---
name: docker-deploy-sync-debug
description: Debug why code changes are not reflected in the browser or production service. Use when the user has modified code, run npm run build, or updated files but the running application still shows old behavior. Applies to Docker Compose deployments where the app service uses COPY (not volume mounts) and runs from /app.
---

# Docker 部署代码未同步排查

## 1. Identify where the production service is running

```bash
ps aux | grep -E "node|npm" | grep -v grep
```

Get the PID, then check its working directory:

```bash
pwdx <PID>
```

Also list Docker containers:

```bash
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}\t{{.Image}}"
```

## 2. Determine if it is a Docker container

If `pwdx` shows `/app` but the host shell cannot access `/app`, the process is likely inside a container with its own mount namespace.

Inspect the container:

```bash
docker inspect -f '{{.State.Pid}} {{.Config.WorkingDir}} {{.HostConfig.Binds}}' <container-name>
```

Empty `Binds` means no host volume is mounted; the code was copied during image build.

## 3. Compare host code with container code

Check the frontend bundle inside the container:

```bash
docker exec <container-name> sh -c 'grep -c "<new-feature-string>" /app/dist/public/assets/index-*.js'
```

Compare with the host build:

```bash
grep -c "<new-feature-string>" dist/public/assets/index-*.js
```

If the container returns 0 and the host returns 1, the running image is stale.

## 4. Fix: rebuild and restart the app container

```bash
cd <project-root>
docker compose up -d --build app
```

Then re-verify the container bundle and ask the user to refresh the browser.

## 5. Alternative: run from host directly

If the user wants to test locally without Docker:

```bash
cd app
npm start
```

Then access `http://<host>:3000`. Note that the database may still be inside the Docker network, so this is mainly useful for frontend-only verification.
