from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
import psycopg2
import psycopg2.extras
import os
import uuid
from datetime import datetime

app = FastAPI(title="PipelineHub - Pipeline Engine", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_HOST = os.getenv("DB_HOST", "localhost")
DB_PORT = os.getenv("DB_PORT", "5432")
DB_NAME = os.getenv("DB_NAME", "pipelinehub")
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASS = os.getenv("DB_PASS", "postgres")

def get_db():
    return psycopg2.connect(
        host=DB_HOST, port=DB_PORT,
        dbname=DB_NAME, user=DB_USER, password=DB_PASS
    )

def init_db():
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS pipelines (
            id UUID PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            repo VARCHAR(255) NOT NULL,
            branch VARCHAR(100) NOT NULL,
            status VARCHAR(20) NOT NULL,
            triggered_by VARCHAR(100),
            started_at TIMESTAMP,
            finished_at TIMESTAMP,
            duration_seconds INT,
            logs TEXT,
            created_at TIMESTAMP DEFAULT NOW()
        )
    """)
    conn.commit()
    cur.close()
    conn.close()

@app.on_event("startup")
def startup():
    init_db()

class PipelineCreate(BaseModel):
    name: str
    repo: str
    branch: str
    triggered_by: Optional[str] = "manual"

class PipelineUpdate(BaseModel):
    status: str
    logs: Optional[str] = None
    duration_seconds: Optional[int] = None

@app.get("/health")
def health():
    return {"status": "ok", "service": "pipeline-engine"}

@app.get("/pipelines")
def list_pipelines():
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute("SELECT * FROM pipelines ORDER BY created_at DESC LIMIT 50")
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return {"pipelines": [dict(r) for r in rows]}

@app.get("/pipelines/{pipeline_id}")
def get_pipeline(pipeline_id: str):
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute("SELECT * FROM pipelines WHERE id = %s", (pipeline_id,))
    row = cur.fetchone()
    cur.close()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Pipeline not found")
    return dict(row)

@app.post("/pipelines", status_code=201)
def create_pipeline(payload: PipelineCreate):
    pipeline_id = str(uuid.uuid4())
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        INSERT INTO pipelines (id, name, repo, branch, status, triggered_by, started_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """, (pipeline_id, payload.name, payload.repo, payload.branch,
          "running", payload.triggered_by, datetime.utcnow()))
    conn.commit()
    cur.close()
    conn.close()
    return {"id": pipeline_id, "status": "running"}

@app.patch("/pipelines/{pipeline_id}")
def update_pipeline(pipeline_id: str, payload: PipelineUpdate):
    conn = get_db()
    cur = conn.cursor()
    cur.execute("""
        UPDATE pipelines
        SET status = %s, logs = %s, duration_seconds = %s, finished_at = %s
        WHERE id = %s
    """, (payload.status, payload.logs, payload.duration_seconds,
          datetime.utcnow(), pipeline_id))
    conn.commit()
    cur.close()
    conn.close()
    return {"id": pipeline_id, "status": payload.status}

@app.get("/stats")
def stats():
    conn = get_db()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    cur.execute("""
        SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status='success' THEN 1 ELSE 0 END) AS success,
            SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
            SUM(CASE WHEN status='running' THEN 1 ELSE 0 END) AS running,
            ROUND(AVG(duration_seconds)) AS avg_duration
        FROM pipelines
    """)
    row = cur.fetchone()
    cur.close()
    conn.close()
    return dict(row)
