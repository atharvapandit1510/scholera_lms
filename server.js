const express = require('express');
const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

const app = express();
const port = Number(process.env.PORT) || 3000;
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const uploadDir = path.join(dataDir, 'uploads');
const databasePath = path.join(dataDir, 'course.json');
const maxFileSize = 50 * 1024 * 1024;
const adminPassword = process.env.ADMIN_PASSWORD || '';
let writeQueue = Promise.resolve();

app.use(express.json({ limit: '100kb' }));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadDir),
    filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
  }),
  limits: { fileSize: maxFileSize, files: 1 },
});

let database = { modules: [], announcements: [] };

function persist() {
  writeQueue = writeQueue.then(async () => {
    const temporaryPath = `${databasePath}.tmp`;
    await fs.writeFile(temporaryPath, JSON.stringify(database, null, 2));
    await fs.rename(temporaryPath, databasePath);
  });
  return writeQueue;
}

function cleanFile(file) {
  const { storedName, ...publicFile } = file;
  return publicFile;
}

function moduleById(id) {
  return database.modules.find((module) => module.id === id);
}

function validText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

function requireProfessor(req, res, next) {
  if (!adminPassword && process.env.NODE_ENV !== 'production') return next();
  const provided = Buffer.from(req.get('x-admin-password') || '');
  const expected = Buffer.from(adminPassword);
  if (!expected.length || provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    return res.status(401).json({ error: 'Professor password required.' });
  }
  next();
}

app.get('/api/state', (_req, res) => {
  res.json({
    modules: database.modules.map((module) => ({
      ...module,
      files: module.files.map(cleanFile),
    })),
    announcements: database.announcements.map((announcement) => ({
      ...announcement,
      files: announcement.files.map(cleanFile),
    })),
  });
});

app.post('/api/modules', requireProfessor, async (req, res, next) => {
  const week = Number(req.body?.week);
  const title = req.body?.title;
  if (!Number.isInteger(week) || week < 1 || week > 52 || !validText(title, 120)) {
    return res.status(400).json({ error: 'Enter a week from 1 to 52 and a title up to 120 characters.' });
  }
  const module = {
    id: crypto.randomUUID(),
    week,
    title: title.trim(),
    published: false,
    createdAt: new Date().toISOString(),
    files: [],
  };
  database.modules.push(module);
  try {
    await persist();
    res.status(201).json({ ...module, files: [] });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/modules/:id', requireProfessor, async (req, res, next) => {
  const module = moduleById(req.params.id);
  if (!module) return res.status(404).json({ error: 'Module not found.' });
  if (typeof req.body?.published !== 'boolean') {
    return res.status(400).json({ error: 'published must be true or false.' });
  }
  module.published = req.body.published;
  try {
    await persist();
    res.json({ ...module, files: module.files.map(cleanFile) });
  } catch (error) {
    next(error);
  }
});

app.post('/api/modules/:id/files', requireProfessor, (req, res, next) => {
  const module = moduleById(req.params.id);
  if (!module) return res.status(404).json({ error: 'Module not found.' });
  upload.single('file')(req, res, async (error) => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Files must be 50 MB or smaller.'
        : error.code === 'LIMIT_FILE_COUNT'
          ? 'Upload one file at a time.'
          : error.message;
      return res.status(400).json({ error: message });
    }
    if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });
    const file = {
      id: crypto.randomUUID(),
      name: path.basename(req.file.originalname).slice(0, 255),
      size: req.file.size,
      mimeType: req.file.mimetype,
      storedName: req.file.filename,
      uploadedAt: new Date().toISOString(),
    };
    module.files.push(file);
    try {
      await persist();
      res.status(201).json(cleanFile(file));
    } catch (persistError) {
      await fs.unlink(req.file.path).catch(() => {});
      next(persistError);
    }
  });
});

function findFile(id) {
  for (const module of database.modules) {
    const file = module.files.find((candidate) => candidate.id === id);
    if (file) return { file, module };
  }
  return null;
}

app.get('/api/files/:id', async (req, res, next) => {
  const result = findFile(req.params.id);
  if (!result) return res.status(404).json({ error: 'File not found.' });
  const announced = database.announcements.some((announcement) =>
    announcement.files.some((file) => file.id === result.file.id));
  if (!result.module.published && !announced) {
    return res.status(403).json({ error: 'This file is not available to students.' });
  }
  try {
    const storedPath = path.join(uploadDir, result.file.storedName);
    await fs.access(storedPath);
    res.download(storedPath, result.file.name);
  } catch (error) {
    if (error.code === 'ENOENT') return res.status(404).json({ error: 'Stored file is missing.' });
    next(error);
  }
});

app.delete('/api/files/:id', requireProfessor, async (req, res, next) => {
  for (const module of database.modules) {
    const index = module.files.findIndex((file) => file.id === req.params.id);
    if (index < 0) continue;
    const [file] = module.files.splice(index, 1);
    database.announcements.forEach((announcement) => {
      announcement.files = announcement.files.filter((item) => item.id !== file.id);
    });
    try {
      await persist();
      await fs.unlink(path.join(uploadDir, file.storedName)).catch(() => {});
      return res.status(204).end();
    } catch (error) {
      next(error);
      return;
    }
  }
  res.status(404).json({ error: 'File not found.' });
});

app.post('/api/announcements', requireProfessor, async (req, res, next) => {
  const { title, body, moduleId } = req.body || {};
  if (!validText(title, 160) || !validText(body, 5000)) {
    return res.status(400).json({ error: 'Add a title (up to 160 characters) and message (up to 5,000 characters).' });
  }
  const module = moduleId ? moduleById(moduleId) : null;
  if (moduleId && !module) return res.status(400).json({ error: 'Selected module was not found.' });
  const announcement = {
    id: crypto.randomUUID(),
    title: title.trim(),
    body: body.trim(),
    moduleId: module?.id || null,
    moduleTitle: module?.title || null,
    week: module?.week || null,
    files: module?.files.map(cleanFile) || [],
    createdAt: new Date().toISOString(),
  };
  database.announcements.push(announcement);
  try {
    await persist();
    res.status(201).json(announcement);
  } catch (error) {
    next(error);
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (!res.headersSent) res.status(500).json({ error: 'The server could not save this change.' });
});

async function start() {
  if (process.env.NODE_ENV === 'production' && !adminPassword) {
    throw new Error('Set ADMIN_PASSWORD before running in production.');
  }
  await fs.mkdir(uploadDir, { recursive: true });
  try {
    database = JSON.parse(await fs.readFile(databasePath, 'utf8'));
    if (!Array.isArray(database.modules) || !Array.isArray(database.announcements)) {
      throw new Error('Invalid course database structure.');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await persist();
  }
  app.listen(port, '0.0.0.0', () => console.log(`Scholera listening on port ${port}`));
}

start().catch((error) => {
  console.error('Could not start Scholera:', error);
  process.exitCode = 1;
});
