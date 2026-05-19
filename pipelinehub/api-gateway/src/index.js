const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const morgan = require('morgan');
const helmet = require('helmet');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const PIPELINE_ENGINE_URL = process.env.PIPELINE_ENGINE_URL || 'http://pipeline-engine:8000';

app.use(helmet());
app.use(cors());
app.use(morgan('combined'));
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'api-gateway', version: '1.0.0' });
});

// Gateway info
app.get('/', (req, res) => {
  res.json({
    service: 'PipelineHub API Gateway',
    version: '1.0.0',
    routes: {
      '/health':    'Gateway health',
      '/api/pipelines': 'List / create pipelines',
      '/api/pipelines/:id': 'Get / update pipeline',
      '/api/stats': 'Dashboard stats',
    }
  });
});

// Proxy all /api/* → pipeline-engine (strip /api prefix)
app.use('/api', createProxyMiddleware({
  target: PIPELINE_ENGINE_URL,
  changeOrigin: true,
  pathRewrite: { '^/api': '' },
  on: {
    error: (err, req, res) => {
      console.error('Proxy error:', err.message);
      res.status(502).json({ error: 'Pipeline engine unavailable', detail: err.message });
    }
  }
}));

// 404 fallback
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found', path: req.path });
});

app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`);
  console.log(`Proxying /api/* → ${PIPELINE_ENGINE_URL}`);
});
