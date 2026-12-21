# Exposure Stage 3

Build and start the HTTP service from this directory:

```sh
docker build -t exposure-stage-3 .
docker run --rm --name exposure-stage-3 -e PORT=3000 -p 3000:3000 -v exposure-stage-3-data:/data exposure-stage-3
```

The service listens on `0.0.0.0:3000`. State is written atomically to `/data/state.json`; the named volume keeps it across container restarts. Check readiness with `curl http://localhost:3000/health`.
