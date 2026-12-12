const app = require('../vercel-app');

module.exports = (req, res) => {
  const query = new URL(req.url, 'http://localhost').searchParams;
  const pathValue = req.query?.path ?? query.get('path');
  const route = Array.isArray(pathValue) ? pathValue.join('/') : pathValue;
  if (!route) return res.status(404).json({ error: 'API route not found.' });
  req.url = `/api/${route}`;
  return app(req, res);
};
