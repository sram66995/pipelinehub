import { useState, useEffect } from 'react';
import './App.css';

const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3000/api';

const STATUS_COLORS = {
  success: '#1D9E75',
  failed:  '#D85A30',
  running: '#BA7517',
  pending: '#888780',
};

const STATUS_LABELS = {
  success: 'Success',
  failed:  'Failed',
  running: 'Running',
  pending: 'Pending',
};

function StatCard({ label, value, color }) {
  return (
    <div className="stat-card">
      <div className="stat-value" style={{ color }}>{value ?? '—'}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function StatusBadge({ status }) {
  return (
    <span className="badge" style={{ backgroundColor: STATUS_COLORS[status] || '#888780' }}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}

function PipelineRow({ pipeline, onSelect }) {
  const duration = pipeline.duration_seconds
    ? `${Math.floor(pipeline.duration_seconds / 60)}m ${pipeline.duration_seconds % 60}s`
    : '—';

  return (
    <tr className="pipeline-row" onClick={() => onSelect(pipeline)}>
      <td>{pipeline.name}</td>
      <td><code>{pipeline.branch}</code></td>
      <td><StatusBadge status={pipeline.status} /></td>
      <td>{pipeline.triggered_by || '—'}</td>
      <td>{duration}</td>
      <td>{pipeline.started_at ? new Date(pipeline.started_at).toLocaleString() : '—'}</td>
    </tr>
  );
}

function LogModal({ pipeline, onClose }) {
  if (!pipeline) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>{pipeline.name}</h2>
            <span className="modal-sub">{pipeline.repo} @ {pipeline.branch}</span>
          </div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-meta">
          <StatusBadge status={pipeline.status} />
          <span>Triggered by: {pipeline.triggered_by || '—'}</span>
          {pipeline.duration_seconds && (
            <span>Duration: {Math.floor(pipeline.duration_seconds / 60)}m {pipeline.duration_seconds % 60}s</span>
          )}
        </div>
        <pre className="log-output">{pipeline.logs || 'No logs available.'}</pre>
      </div>
    </div>
  );
}

function TriggerModal({ onClose, onSubmit }) {
  const [form, setForm] = useState({ name: '', repo: '', branch: 'main', triggered_by: 'manual' });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-sm" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Trigger pipeline</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="form-group">
          <label>Pipeline name</label>
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="build-and-deploy" />
        </div>
        <div className="form-group">
          <label>Repository</label>
          <input value={form.repo} onChange={e => set('repo', e.target.value)} placeholder="github.com/org/repo" />
        </div>
        <div className="form-group">
          <label>Branch</label>
          <input value={form.branch} onChange={e => set('branch', e.target.value)} />
        </div>
        <div className="form-group">
          <label>Triggered by</label>
          <input value={form.triggered_by} onChange={e => set('triggered_by', e.target.value)} placeholder="github-actions / manual" />
        </div>
        <button className="btn-primary" onClick={() => onSubmit(form)}>Run pipeline</button>
      </div>
    </div>
  );
}

export default function App() {
  const [pipelines, setPipelines] = useState([]);
  const [stats, setStats]         = useState({});
  const [selected, setSelected]   = useState(null);
  const [showTrigger, setShowTrigger] = useState(false);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState(null);

  const fetchData = async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        fetch(`${API_BASE}/pipelines`),
        fetch(`${API_BASE}/stats`),
      ]);
      const pData = await pRes.json();
      const sData = await sRes.json();
      setPipelines(pData.pipelines || []);
      setStats(sData);
      setError(null);
    } catch (e) {
      setError('Could not reach API gateway. Is it running?');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const timer = setInterval(fetchData, 10000);
    return () => clearInterval(timer);
  }, []);

  const triggerPipeline = async (form) => {
    try {
      await fetch(`${API_BASE}/pipelines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      setShowTrigger(false);
      fetchData();
    } catch {
      alert('Failed to trigger pipeline');
    }
  };

  return (
    <div className="app">
      <header className="header">
        <div className="header-left">
          <div className="logo">PipelineHub</div>
          <span className="header-sub">CI/CD Status Dashboard</span>
        </div>
        <div className="header-right">
          <button className="btn-secondary" onClick={fetchData}>Refresh</button>
          <button className="btn-primary" onClick={() => setShowTrigger(true)}>+ Trigger</button>
        </div>
      </header>

      <main className="main">
        {error && <div className="error-banner">{error}</div>}

        <div className="stats-row">
          <StatCard label="Total runs"    value={stats.total}        color="var(--text-primary)" />
          <StatCard label="Success"       value={stats.success}      color={STATUS_COLORS.success} />
          <StatCard label="Failed"        value={stats.failed}       color={STATUS_COLORS.failed} />
          <StatCard label="Running"       value={stats.running}      color={STATUS_COLORS.running} />
          <StatCard label="Avg duration"  value={stats.avg_duration ? `${stats.avg_duration}s` : '—'} color="var(--text-secondary)" />
        </div>

        <section className="table-section">
          <h2 className="section-title">Pipeline runs</h2>
          {loading ? (
            <div className="empty">Loading...</div>
          ) : pipelines.length === 0 ? (
            <div className="empty">No pipelines yet. Trigger your first run!</div>
          ) : (
            <table className="pipeline-table">
              <thead>
                <tr>
                  <th>Name</th><th>Branch</th><th>Status</th>
                  <th>Triggered by</th><th>Duration</th><th>Started</th>
                </tr>
              </thead>
              <tbody>
                {pipelines.map(p => (
                  <PipelineRow key={p.id} pipeline={p} onSelect={setSelected} />
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>

      {selected    && <LogModal     pipeline={selected} onClose={() => setSelected(null)} />}
      {showTrigger && <TriggerModal onClose={() => setShowTrigger(false)} onSubmit={triggerPipeline} />}
    </div>
  );
}
