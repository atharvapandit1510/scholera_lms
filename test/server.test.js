const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const appRoot = path.resolve(__dirname, '..');
const password = 'test-professor-password';

async function availablePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startServer(dataDir, port) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: appRoot,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, NODE_ENV: 'production', ADMIN_PASSWORD: password },
    stdio: 'ignore',
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited with ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/state`);
      if (response.ok) return { child, baseUrl };
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill();
  throw new Error('Server did not start in time.');
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await once(child, 'exit');
}

test('course data, uploads, access control, and persistence work across restart', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'scholera-test-'));
  const port = await availablePort();
  let server = await startServer(dataDir, port);
  t.after(async () => {
    await stopServer(server.child);
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const { baseUrl } = server;
  const unauthorized = await fetch(`${baseUrl}/api/modules`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ week: 1, title: 'Week one' }),
  });
  assert.equal(unauthorized.status, 401);

  const headers = { 'Content-Type': 'application/json', 'x-admin-password': password };
  const created = await fetch(`${baseUrl}/api/modules`, {
    method: 'POST', headers, body: JSON.stringify({ week: 1, title: 'Foundations' }),
  });
  assert.equal(created.status, 201);
  const module = await created.json();

  const form = new FormData();
  form.append('file', new Blob(['real course material']), 'lecture notes.txt');
  const uploaded = await fetch(`${baseUrl}/api/modules/${module.id}/files`, {
    method: 'POST', headers: { 'x-admin-password': password }, body: form,
  });
  assert.equal(uploaded.status, 201);
  const file = await uploaded.json();
  assert.equal((await fetch(`${baseUrl}/api/files/${file.id}`)).status, 403);

  const published = await fetch(`${baseUrl}/api/modules/${module.id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ published: true }),
  });
  assert.equal(published.status, 200);

  const downloaded = await fetch(`${baseUrl}/api/files/${file.id}`);
  assert.equal(await downloaded.text(), 'real course material');

  const announcement = await fetch(`${baseUrl}/api/announcements`, {
    method: 'POST', headers, body: JSON.stringify({ title: 'Welcome', body: 'Class starts Monday.', moduleId: module.id }),
  });
  assert.equal(announcement.status, 201);

  await stopServer(server.child);
  server = await startServer(dataDir, port);
  const persisted = await (await fetch(`${baseUrl}/api/state`)).json();
  assert.equal(persisted.modules.length, 1);
  assert.equal(persisted.modules[0].files[0].id, file.id);
  assert.equal(persisted.modules[0].published, true);
  assert.equal(persisted.announcements[0].title, 'Welcome');
});
