apiVersion: v1
kind: Namespace
metadata:
  name: vietticket-production
  labels:
    app.kubernetes.io/part-of: vietticket
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: vietticket-api
  namespace: vietticket-production
automountServiceAccountToken: false
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: vietticket-outbox
  namespace: vietticket-production
automountServiceAccountToken: false
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: vietticket-worker
  namespace: vietticket-production
automountServiceAccountToken: false
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: vietticket-reconcile
  namespace: vietticket-production
automountServiceAccountToken: false
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: vietticket-migration
  namespace: vietticket-production
automountServiceAccountToken: false
---
apiVersion: batch/v1
kind: Job
metadata:
  name: vietticket-migration-__RELEASE_ID__
  namespace: vietticket-production
  labels: { app.kubernetes.io/part-of: vietticket, release: __RELEASE_ID__ }
spec:
  backoffLimit: 1
  ttlSecondsAfterFinished: 86400
  template:
    metadata:
      labels: { app: vietticket-migration, release: __RELEASE_ID__ }
    spec:
      serviceAccountName: vietticket-migration
      automountServiceAccountToken: false
      restartPolicy: Never
      securityContext: { runAsNonRoot: true, fsGroup: 1000, fsGroupChangePolicy: OnRootMismatch, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: migration
          image: __BACKEND_IMAGE__
          imagePullPolicy: IfNotPresent
          command: ["node", "database/scripts/migrate.js"]
          envFrom:
            - secretRef: { name: vietticket-migration-runtime }
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop:
                - ALL
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { cpu: "1", memory: 512Mi }
          volumeMounts: [{ name: tmp, mountPath: /tmp }]
      volumes: [{ name: tmp, emptyDir: { sizeLimit: 64Mi } }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vietticket-api-__SLOT__
  namespace: vietticket-production
  labels: { app: vietticket-api, slot: __SLOT__, release: __RELEASE_ID__ }
spec:
  replicas: 2
  selector: { matchLabels: { app: vietticket-api, slot: __SLOT__ } }
  template:
    metadata:
      labels: { app: vietticket-api, slot: __SLOT__, release: __RELEASE_ID__, app.kubernetes.io/part-of: vietticket }
    spec:
      serviceAccountName: vietticket-api
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 30
      securityContext: { runAsNonRoot: true, fsGroup: 1000, fsGroupChangePolicy: OnRootMismatch, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: api
          image: __BACKEND_IMAGE__
          imagePullPolicy: IfNotPresent
          command: ["node", "src/server.js"]
          env: [{ name: PROCESS_ROLE, value: api }, { name: RELEASE_ID, value: __RELEASE_ID__ }]
          envFrom: [{ secretRef: { name: vietticket-api-runtime } }]
          ports: [{ name: http, containerPort: 5000 }]
          livenessProbe: { httpGet: { path: /live, port: http }, initialDelaySeconds: 10, periodSeconds: 10 }
          readinessProbe: { httpGet: { path: /ready, port: http }, initialDelaySeconds: 5, periodSeconds: 5 }
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop:
                - ALL
          resources:
            requests: { cpu: 250m, memory: 256Mi }
            limits: { cpu: "1", memory: 768Mi }
          volumeMounts: [{ name: tmp, mountPath: /tmp }, { name: runtime-logs, mountPath: /app/backend/logs }]
      volumes: [{ name: tmp, emptyDir: { sizeLimit: 128Mi } }, { name: runtime-logs, emptyDir: { sizeLimit: 64Mi } }]
---
apiVersion: v1
kind: Service
metadata:
  name: backend-__SLOT__
  namespace: vietticket-production
spec:
  selector: { app: vietticket-api, slot: __SLOT__ }
  ports: [{ name: http, port: 5000, targetPort: http }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vietticket-outbox-__SLOT__
  namespace: vietticket-production
spec:
  replicas: 1
  selector: { matchLabels: { app: vietticket-outbox, slot: __SLOT__ } }
  template:
    metadata:
      labels: { app: vietticket-outbox, slot: __SLOT__, release: __RELEASE_ID__, app.kubernetes.io/part-of: vietticket }
    spec:
      serviceAccountName: vietticket-outbox
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 120
      securityContext: { runAsNonRoot: true, fsGroup: 1000, fsGroupChangePolicy: OnRootMismatch, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: outbox
          image: __BACKEND_IMAGE__
          command: ["node", "src/outbox.js"]
          env: [{ name: PROCESS_ROLE, value: outbox }, { name: RELEASE_ID, value: __RELEASE_ID__ }]
          envFrom: [{ secretRef: { name: vietticket-outbox-runtime } }]
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
          resources: { requests: { cpu: 100m, memory: 128Mi }, limits: { cpu: 500m, memory: 384Mi } }
          volumeMounts: [{ name: tmp, mountPath: /tmp }, { name: runtime-logs, mountPath: /app/backend/logs }]
      volumes: [{ name: tmp, emptyDir: { sizeLimit: 64Mi } }, { name: runtime-logs, emptyDir: { sizeLimit: 64Mi } }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vietticket-worker-__SLOT__
  namespace: vietticket-production
spec:
  replicas: 1
  selector: { matchLabels: { app: vietticket-worker, slot: __SLOT__ } }
  template:
    metadata:
      labels: { app: vietticket-worker, slot: __SLOT__, release: __RELEASE_ID__, app.kubernetes.io/part-of: vietticket }
    spec:
      serviceAccountName: vietticket-worker
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 120
      securityContext: { runAsNonRoot: true, fsGroup: 1000, fsGroupChangePolicy: OnRootMismatch, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: worker
          image: __BACKEND_IMAGE__
          command: ["node", "src/worker.js"]
          env: [{ name: PROCESS_ROLE, value: worker }, { name: RELEASE_ID, value: __RELEASE_ID__ }]
          envFrom: [{ secretRef: { name: vietticket-worker-runtime } }]
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
          resources: { requests: { cpu: 250m, memory: 256Mi }, limits: { cpu: "1", memory: 768Mi } }
          volumeMounts:
            - { name: tmp, mountPath: /tmp }
            - { name: runtime-logs, mountPath: /app/backend/logs }
            - { name: release-manifest, mountPath: /run/vietticket, readOnly: true }
      volumes:
        - { name: tmp, emptyDir: { sizeLimit: 64Mi } }
        - { name: runtime-logs, emptyDir: { sizeLimit: 64Mi } }
        - name: release-manifest
          configMap: { name: vietticket-chain-release-__RELEASE_ID__ }
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vietticket-reconcile-__SLOT__
  namespace: vietticket-production
spec:
  replicas: 1
  selector: { matchLabels: { app: vietticket-reconcile, slot: __SLOT__ } }
  template:
    metadata:
      labels: { app: vietticket-reconcile, slot: __SLOT__, release: __RELEASE_ID__, app.kubernetes.io/part-of: vietticket }
    spec:
      serviceAccountName: vietticket-reconcile
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 30
      securityContext: { runAsNonRoot: true, fsGroup: 1000, fsGroupChangePolicy: OnRootMismatch, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: reconcile
          image: __BACKEND_IMAGE__
          command: ["node", "src/reconcile.js"]
          env: [{ name: PROCESS_ROLE, value: reconciliation }, { name: RELEASE_ID, value: __RELEASE_ID__ }]
          envFrom: [{ secretRef: { name: vietticket-reconcile-runtime } }]
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
          resources: { requests: { cpu: 100m, memory: 128Mi }, limits: { cpu: 500m, memory: 384Mi } }
          volumeMounts: [{ name: tmp, mountPath: /tmp }, { name: runtime-logs, mountPath: /app/backend/logs }]
      volumes: [{ name: tmp, emptyDir: { sizeLimit: 64Mi } }, { name: runtime-logs, emptyDir: { sizeLimit: 64Mi } }]
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vietticket-frontend-__SLOT__
  namespace: vietticket-production
spec:
  replicas: 2
  selector: { matchLabels: { app: vietticket-frontend, slot: __SLOT__ } }
  template:
    metadata:
      labels: { app: vietticket-frontend, slot: __SLOT__, release: __RELEASE_ID__, app.kubernetes.io/part-of: vietticket }
    spec:
      automountServiceAccountToken: false
      securityContext: { runAsNonRoot: true, seccompProfile: { type: RuntimeDefault } }
      containers:
        - name: frontend
          image: __FRONTEND_IMAGE__
          ports: [{ name: http, containerPort: 8080 }]
          livenessProbe: { httpGet: { path: /, port: http }, initialDelaySeconds: 5, periodSeconds: 10 }
          readinessProbe: { httpGet: { path: /, port: http }, initialDelaySeconds: 3, periodSeconds: 5 }
          securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } }
          resources: { requests: { cpu: 50m, memory: 64Mi }, limits: { cpu: 250m, memory: 192Mi } }
          volumeMounts: [{ name: tmp, mountPath: /tmp }]
      volumes: [{ name: tmp, emptyDir: { sizeLimit: 64Mi } }]
---
apiVersion: v1
kind: Service
metadata:
  name: vietticket-frontend-__SLOT__
  namespace: vietticket-production
spec:
  selector: { app: vietticket-frontend, slot: __SLOT__ }
  ports: [{ name: http, port: 80, targetPort: http }]
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: vietticket-preview-__SLOT__
  namespace: vietticket-production
  annotations:
    nginx.ingress.kubernetes.io/force-ssl-redirect: "true"
    nginx.ingress.kubernetes.io/hsts: "true"
    nginx.ingress.kubernetes.io/hsts-max-age: "31536000"
spec:
  tls: [{ hosts: ["preview-__SLOT__.__HOST__"], secretName: __TLS_SECRET__ }]
  rules:
    - host: preview-__SLOT__.__HOST__
      http:
        paths:
          - path: /
            pathType: Prefix
            backend: { service: { name: vietticket-frontend-__SLOT__, port: { number: 80 } } }
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata: { name: vietticket-api-__SLOT__, namespace: vietticket-production }
spec:
  minAvailable: 1
  selector: { matchLabels: { app: vietticket-api, slot: __SLOT__ } }
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: vietticket-api-__SLOT__, namespace: vietticket-production }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: vietticket-api-__SLOT__ }
  minReplicas: 2
  maxReplicas: 10
  behavior:
    scaleDown: { stabilizationWindowSeconds: 300 }
  metrics:
    - type: Resource
      resource: { name: cpu, target: { type: Utilization, averageUtilization: 65 } }
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: vietticket-default-deny, namespace: vietticket-production }
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: vietticket-allowed-traffic, namespace: vietticket-production }
spec:
  podSelector: { matchLabels: { app.kubernetes.io/part-of: vietticket } }
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        - namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: ingress-nginx } }
        - namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: monitoring } }
        - podSelector: {}
  egress:
    - to: [{ namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: kube-system } } }]
      ports: [{ protocol: UDP, port: 53 }, { protocol: TCP, port: 53 }]
    - ports: [{ protocol: TCP, port: 3306 }, { protocol: TCP, port: 6379 }, { protocol: TCP, port: 443 }]
