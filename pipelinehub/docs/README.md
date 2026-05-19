# PipelineHub — CI/CD Status Dashboard

> A production-grade DevOps portfolio project built with microservices architecture,
> containerised with Docker, automated via Jenkins, deployed on Azure AKS using Helm,
> and monitored with Prometheus + Grafana.

---

## Architecture overview

```
Developer (Ubuntu)
    │
    │  git push
    ▼
GitHub Repository
    │
    │  webhook trigger
    ▼
Jenkins CI/CD Pipeline
    ├── Checkout source
    ├── Lint & test (parallel)
    ├── docker build (3 images)
    ├── Trivy security scan
    ├── docker push → Docker Hub
    └── helm upgrade → AKS
                │
                ▼
        Azure AKS Cluster
        ┌──────────────────────────────────┐
        │  Nginx Ingress Controller         │
        │   ├── ui-service (React/Nginx)    │
        │   ├── api-gateway (Node.js)       │
        │   └── pipeline-engine (Python)    │
        └──────────────────────────────────┘
                │
                ▼
        Prometheus + Grafana (monitoring)
```

---

## Services

| Service | Port | Tech stack | Role |
|---|---|---|---|
| `ui-service` | 80 | React 18 + Nginx | Dashboard UI |
| `api-gateway` | 3000 | Node.js + Express | Proxy + routing |
| `pipeline-engine` | 8000 | Python FastAPI + PostgreSQL | Business logic + data |

---

## Phase 1 — Local development setup

### Prerequisites

```bash
# Verify installed tools
git --version        # >= 2.x
docker --version     # >= 24.x
node --version       # >= 20.x
python3 --version    # >= 3.11
```

### 1. Clone and initialise repo

```bash
git clone https://github.com/<your-username>/pipelinehub.git
cd pipelinehub

# Set up branching strategy
git checkout -b dev
git push -u origin dev
```

### 2. Build Docker images locally

Each service has its own `Dockerfile`. Build and test individually:

```bash
# ── pipeline-engine ───────────────────────────────────────
cd pipeline-engine
docker build -t pipelinehub-pipeline-engine:local .

docker run -d \
  --name pipeline-engine \
  -p 8000:8000 \
  -e DB_HOST=host.docker.internal \
  -e DB_NAME=pipelinehub \
  -e DB_USER=postgres \
  -e DB_PASS=postgres \
  pipelinehub-pipeline-engine:local

# Test health
curl http://localhost:8000/health
# → {"status":"ok","service":"pipeline-engine"}

cd ..

# ── api-gateway ───────────────────────────────────────────
cd api-gateway
docker build -t pipelinehub-api-gateway:local .

docker run -d \
  --name api-gateway \
  -p 3000:3000 \
  -e PIPELINE_ENGINE_URL=http://pipeline-engine:8000 \
  --link pipeline-engine \
  pipelinehub-api-gateway:local

# Test health
curl http://localhost:3000/health
# → {"status":"ok","service":"api-gateway"}

cd ..

# ── ui-service ────────────────────────────────────────────
cd ui-service
docker build \
  --build-arg REACT_APP_API_URL=http://localhost:3000 \
  -t pipelinehub-ui:local .

docker run -d \
  --name ui-service \
  -p 8080:80 \
  pipelinehub-ui:local

# Open in browser
# http://localhost:8080

cd ..
```

### 3. Test the API manually

```bash
# Create a pipeline run
curl -X POST http://localhost:3000/api/pipelines \
  -H "Content-Type: application/json" \
  -d '{
    "name": "build-and-deploy",
    "repo": "github.com/org/pipelinehub",
    "branch": "main",
    "triggered_by": "jenkins"
  }'

# List all pipelines
curl http://localhost:3000/api/pipelines

# Get stats
curl http://localhost:3000/api/stats
```

### 4. Push to Docker Hub

```bash
DOCKERHUB_USER=your-dockerhub-username

docker tag pipelinehub-ui:local             ${DOCKERHUB_USER}/pipelinehub-ui:v1
docker tag pipelinehub-api-gateway:local    ${DOCKERHUB_USER}/pipelinehub-api-gateway:v1
docker tag pipelinehub-pipeline-engine:local ${DOCKERHUB_USER}/pipelinehub-pipeline-engine:v1

docker login
docker push ${DOCKERHUB_USER}/pipelinehub-ui:v1
docker push ${DOCKERHUB_USER}/pipelinehub-api-gateway:v1
docker push ${DOCKERHUB_USER}/pipelinehub-pipeline-engine:v1
```

---

## Dockerfile highlights (explain in interview)

### Multi-stage builds — why?
- Stage 1 (`builder`): installs all dependencies, compiles/builds
- Stage 2 (`runtime`): copies only the compiled output — no build tools, smaller image
- Result: `ui-service` goes from ~1.2GB (node:20) → ~25MB (nginx:alpine)

### Security practices in Dockerfiles
- `RUN useradd` — never run as root
- `HEALTHCHECK` — Kubernetes uses this for liveness probes
- `dumb-init` — proper PID 1 signal handling in Node container
- `--no-cache` / `npm ci` — reproducible, clean installs

---

## Jenkins setup (local)

### Install Jenkins on Ubuntu

```bash
# Install Java
sudo apt update
sudo apt install -y openjdk-17-jdk

# Add Jenkins repo
curl -fsSL https://pkg.jenkins.io/debian-stable/jenkins.io-2023.key \
  | sudo tee /usr/share/keyrings/jenkins-keyring.asc > /dev/null

echo deb [signed-by=/usr/share/keyrings/jenkins-keyring.asc] \
  https://pkg.jenkins.io/debian-stable binary/ \
  | sudo tee /etc/apt/sources.list.d/jenkins.list > /dev/null

sudo apt update && sudo apt install -y jenkins
sudo systemctl enable --now jenkins

# Get initial admin password
sudo cat /var/lib/jenkins/secrets/initialAdminPassword
```

### Jenkins credentials to configure

Go to `Manage Jenkins → Credentials` and add:

| ID | Type | Value |
|---|---|---|
| `dockerhub-username` | Secret text | Your Docker Hub username |
| `dockerhub-password` | Secret text | Your Docker Hub password/token |
| `kubeconfig-aks` | Secret file | AKS kubeconfig file (Phase 3) |

### Create pipeline job

1. New Item → Pipeline
2. SCM: Git → your repo URL
3. Script Path: `jenkins/Jenkinsfile`
4. Build Triggers: GitHub hook trigger for GITScm polling

---

## Git branching strategy

```
main        ← production only, protected branch
  └── dev   ← integration branch
        └── feature/add-pipeline-api   ← feature work
        └── feature/ui-dashboard       ← feature work
        └── fix/health-check           ← bug fixes
```

```bash
# Daily workflow
git checkout dev
git checkout -b feature/my-feature
# ... make changes ...
git add . && git commit -m "feat: add pipeline status filter"
git push origin feature/my-feature
# → raise PR to dev → merge → Jenkins triggers on dev
# → raise PR to main → merge → Jenkins deploys to AKS
```

---

## Project structure

```
pipelinehub/
├── ui-service/
│   ├── src/
│   │   ├── App.jsx          ← Main dashboard component
│   │   ├── App.css          ← Dashboard styles
│   │   └── index.js         ← React entry point
│   ├── public/
│   │   └── index.html
│   ├── nginx.conf           ← Production Nginx config
│   ├── package.json
│   └── Dockerfile           ← Multi-stage: node build → nginx serve
│
├── api-gateway/
│   ├── src/
│   │   └── index.js         ← Express proxy server
│   ├── package.json
│   └── Dockerfile           ← Multi-stage: deps → dumb-init runtime
│
├── pipeline-engine/
│   ├── app/
│   │   └── main.py          ← FastAPI app + PostgreSQL
│   ├── requirements.txt
│   └── Dockerfile           ← Multi-stage: gcc build → slim runtime
│
├── jenkins/
│   └── Jenkinsfile          ← 7-stage CI/CD pipeline
│
├── terraform/               ← Phase 3: AKS infra (coming next)
├── helm/                    ← Phase 4: Helm charts (coming next)
├── monitoring/              ← Phase 5: Prometheus + Grafana (coming next)
│
└── docs/
    └── README.md            ← This file
```

---

## What's next

| Phase | Topic | Status |
|---|---|---|
| Phase 1 | Local dev + Docker + Jenkins | ✅ Done |
| Phase 2 | Jenkins full pipeline setup | 🔜 Next |
| Phase 3 | Terraform → Azure AKS | 🔜 |
| Phase 4 | Helm charts + Ingress + HPA | 🔜 |
| Phase 5 | Prometheus + Grafana | 🔜 |
| Phase 6 | Full documentation + screenshots | 🔜 |

---

## Interview talking points

- **Why microservices?** Each service has a single responsibility, scales independently, and can be deployed without affecting others.
- **Why multi-stage Docker builds?** Separates build-time dependencies from runtime — smaller, more secure images.
- **Why Jenkins over GitHub Actions?** Jenkins runs on-premise, gives full control, and is widely used in enterprise environments.
- **How do services communicate?** UI → API Gateway (HTTP) → Pipeline Engine (HTTP). Gateway is the single entry point.
- **How is the database managed?** PostgreSQL runs as a pod in AKS with a Persistent Volume Claim (PVC) so data survives pod restarts.
