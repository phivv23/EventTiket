const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");

test("M6 renderer rejects mutable images and emits isolated production workloads", () => {
  const { renderProductionManifest } = require("../../deploy/kubernetes/render");
  const base = {
    backendImage: `ghcr.io/phivv23/vietticket-backend@sha256:${"a".repeat(64)}`,
    frontendImage: `ghcr.io/phivv23/vietticket-frontend@sha256:${"b".repeat(64)}`,
    releaseId: "m6-20260825-01", slot: "green", host: "tickets.example.vn", tlsSecret: "vietticket-production-tls",
  };
  assert.throws(() => renderProductionManifest({ ...base, backendImage: "ghcr.io/phivv23/vietticket-backend:latest" }), /digest/i);
  assert.throws(() => renderProductionManifest({ ...base, slot: "purple" }), /slot/i);
  const manifest = renderProductionManifest(base);
  for (const workload of ["vietticket-api-green", "vietticket-outbox-green", "vietticket-worker-green", "vietticket-reconcile-green", "vietticket-frontend-green"]) {
    assert.match(manifest, new RegExp(`name: ${workload}`));
  }
  assert.match(manifest, /name: vietticket-migration-m6-20260825-01/);
  assert.match(manifest, /ghcr\.io\/phivv23\/vietticket-backend@sha256:a{64}/);
  assert.match(manifest, /readOnlyRootFilesystem: true/);
  assert.match(manifest, /allowPrivilegeEscalation: false/);
  assert.match(manifest, /runAsNonRoot: true/);
  assert.match(manifest, /fsGroup: 1000/);
  assert.match(manifest, /mountPath: \/app\/backend\/logs/);
  assert.match(manifest, /capabilities:\s+drop:\s+- ALL/);
  assert.match(manifest, /resources:\s+requests:/);
  assert.match(manifest, /path: \/live/);
  assert.match(manifest, /path: \/ready/);
  assert.match(manifest, /name: vietticket-worker-runtime/);
  assert.doesNotMatch(manifest, /kind: Secret\b|RELAYER_PRIVATE_KEY|PAYOS_API_KEY:/);
  assert.doesNotMatch(manifest, /name: backend\s/);
  assert.match(manifest, /kind: HorizontalPodAutoscaler/);
  assert.match(manifest, /kind: PodDisruptionBudget/);
  assert.match(manifest, /kind: NetworkPolicy/);
});

test("M6 traffic switch stays separate from candidate apply and uses an explicit slot", () => {
  const traffic = fs.readFileSync(path.join(root, "deploy/kubernetes/traffic-service.yaml"), "utf8");
  assert.match(traffic, /name: backend/);
  assert.match(traffic, /slot: blue/);
  assert.match(traffic, /Do not apply this file during candidate deployment/);
});

test("M6 alert rules cover SLO, payment, queue, RPC, relayer and gate ownership", () => {
  const alerts = fs.readFileSync(path.join(root, "deploy/observability/prometheus-rules.yaml"), "utf8");
  for (const alert of [
    "VietTicketApiAvailabilityBurn",
    "VietTicketCheckoutLatency",
    "VietTicketPaymentMismatch",
    "VietTicketOutboxBacklog",
    "VietTicketRpcCircuitOpen",
    "VietTicketRelayerLowBalance",
    "VietTicketGateConflict",
  ]) assert.match(alerts, new RegExp(`alert: ${alert}`));
  assert.match(alerts, /severity: critical/);
  assert.match(alerts, /owner: platform-oncall/);
  assert.match(alerts, /runbook_url:/);
});

test("M6 frontend and compose containers enforce non-root and bounded resources", () => {
  const backendDockerfile = fs.readFileSync(path.join(root, "backend/Dockerfile"), "utf8");
  const dockerfile = fs.readFileSync(path.join(root, "frontend/Dockerfile"), "utf8");
  const nginx = fs.readFileSync(path.join(root, "docker/nginx/nginx.conf"), "utf8");
  const compose = fs.readFileSync(path.join(root, "docker-compose.prod.yml"), "utf8");
  assert.match(dockerfile, /USER nginx/);
  assert.match(dockerfile, /127\.0\.0\.1:8080/);
  assert.match(nginx, /listen 8080/);
  assert.match(nginx, /pid \/tmp\/nginx\.pid/);
  assert.match(nginx, /map \$uri \$response_cache_control/);
  assert.match(nginx, /add_header Cache-Control \$response_cache_control always/);
  assert.doesNotMatch(nginx, /add_header Cache-Control "(?:no-store|public)/);
  assert.match(compose, /read_only: true/);
  assert.match(compose, /cap_drop:\s+- ALL/);
  assert.match(compose, /mem_limit:/);
  assert.match(compose, /pids_limit:/);
  assert.match(compose, /\/app\/backend\/logs:size=64m,mode=0700,uid=1000,gid=1000/);
  assert.match(backendDockerfile, /FROM node:20-alpine@sha256:[0-9a-f]{64}/);
  assert.match(dockerfile, /FROM node:20-alpine@sha256:[0-9a-f]{64}/);
  assert.match(dockerfile, /FROM nginx:alpine@sha256:[0-9a-f]{64}/);
});
