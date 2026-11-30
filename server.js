const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
require('dotenv').config();

const db = require('./db');

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOAD_DIR = path.join(ROOT_DIR, 'images', 'uploads');
const PORTFOLIO_FILE = path.join(DATA_DIR, 'portfolio.json');
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.createHash('sha256').update(ROOT_DIR).digest('hex');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

async function syncJsonAndCv() {
  const data = await db.getPortfolioFromDb();
  if (data) {
    fs.writeFileSync(PORTFOLIO_FILE, JSON.stringify(data, null, 2), 'utf8');
    const cvScript = path.join(ROOT_DIR, 'scripts', 'generate_cv.py');
    if (fs.existsSync(cvScript)) {
      execFile('python', [cvScript], { cwd: ROOT_DIR }, (err) => {
        if (err) console.error('[CV AUTO-UPDATE ERROR]', err.message);
        else console.log('[CV AUTO-UPDATE] Regenerated CV.pdf from MySQL');
      });
    }
  }
}

function createToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 24 * 60 * 60 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function requireAuth(req, res) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'owner' || !payload.userId) {
    sendJson(res, 401, { error: 'Unauthorized. Owner login required.' });
    return null;
  }
  return payload;
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
  });
  res.end(body);
}

function readBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  const cleanPath = decodeURIComponent(pathname).split('?')[0];
  if (
    cleanPath.includes('auth.json') ||
    cleanPath.includes('messages.json') ||
    cleanPath.includes('.env') ||
    cleanPath === '/server.js' ||
    cleanPath === '/db.js' ||
    cleanPath.includes('..')
  ) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  let filePath = path.join(ROOT_DIR, cleanPath === '/' ? 'index.html' : cleanPath);
  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not Found');
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method.toUpperCase() === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
    });
    return res.end();
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  const method = req.method.toUpperCase();

  try {
    // ---- Health Check ----
    if (pathname === '/api/health' && method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        database: 'mysql',
        host: db.DB_HOST,
        databaseName: db.DB_NAME
      });
    }

    // ---- Public Portfolio API (MySQL) ----
    if (pathname === '/api/portfolio' && method === 'GET') {
      const data = await db.getPortfolioFromDb();
      return sendJson(res, 200, data);
    }

    if (pathname === '/api/contact' && method === 'POST') {
      const body = await readBody(req);
      await db.createMessageInDb(body);
      return sendJson(res, 200, { ok: true });
    }

    // ---- Auth API (MySQL users table) ----
    if (pathname === '/api/auth/config' && method === 'GET') {
      return sendJson(res, 200, { authMode: 'email_password', database: 'mysql' });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readBody(req);
      const user = await db.getUserByEmail(String(body.email || '').trim());
      if (!user) {
        return sendJson(res, 401, { error: 'Owner email does not match.' });
      }
      const passwordOk = db.verifyPassword(body.password, user.password_salt, user.password_hash);
      if (!passwordOk) {
        return sendJson(res, 401, { error: 'Incorrect password.' });
      }
      const token = createToken({ role: user.role, userId: user.id, email: user.email });
      return sendJson(res, 200, { ok: true, token });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const session = requireAuth(req, res);
      if (!session) return;
      const user = await db.getOwnerUser();
      return sendJson(res, 200, { ok: true, email: user.email, userId: user.id });
    }

    if (pathname === '/api/auth/settings' && method === 'POST') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      const user = await db.getOwnerUser();
      const nextEmail = (body.email && String(body.email).includes('@'))
        ? String(body.email).trim()
        : user.email;
      await db.updateOwnerCredentials(user.id, nextEmail, body.newPassword);
      return sendJson(res, 200, { ok: true, email: nextEmail });
    }

    // ---- Protected Portfolio CRUD API (MySQL) ----
    if (pathname === '/api/messages' && method === 'GET') {
      const session = requireAuth(req, res);
      if (!session) return;
      const msgs = await db.getMessagesFromDb(session.userId);
      return sendJson(res, 200, msgs);
    }

    if (pathname.startsWith('/api/messages/') && method === 'DELETE') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      await db.deleteMessageInDb(session.userId, id);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/portfolio/profile' && method === 'PUT') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      const profile = await db.updateProfileInDb(session.userId, body);
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true, profile });
    }

    if (pathname === '/api/projects' && method === 'POST') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      const project = await db.createProjectInDb(session.userId, body);
      await syncJsonAndCv();
      return sendJson(res, 201, { ok: true, project });
    }

    if (pathname === '/api/projects/reorder' && method === 'PUT') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      await db.reorderProjectsInDb(session.userId, Array.isArray(body.ids) ? body.ids : []);
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith('/api/projects/') && method === 'PUT') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      const body = await readBody(req);
      const project = await db.updateProjectInDb(session.userId, id, body);
      if (!project) return sendJson(res, 404, { error: 'Project not found' });
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true, project });
    }

    if (pathname.startsWith('/api/projects/') && method === 'DELETE') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      await db.deleteProjectInDb(session.userId, id);
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/journey' && method === 'POST') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      const item = await db.createJourneyInDb(session.userId, body);
      await syncJsonAndCv();
      return sendJson(res, 201, { ok: true, item });
    }

    if (pathname.startsWith('/api/journey/') && method === 'PUT') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      const body = await readBody(req);
      const item = await db.updateJourneyInDb(session.userId, id, body);
      if (!item) return sendJson(res, 404, { error: 'Role/Journey item not found' });
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true, item });
    }

    if (pathname.startsWith('/api/journey/') && method === 'DELETE') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      await db.deleteJourneyInDb(session.userId, id);
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/achievements' && method === 'POST') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      const achievement = await db.createAchievementInDb(session.userId, body);
      await syncJsonAndCv();
      return sendJson(res, 201, { ok: true, achievement });
    }

    if (pathname.startsWith('/api/achievements/') && method === 'PUT') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      const body = await readBody(req);
      const achievement = await db.updateAchievementInDb(session.userId, id, body);
      if (!achievement) return sendJson(res, 404, { error: 'Achievement not found' });
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true, achievement });
    }

    if (pathname.startsWith('/api/achievements/') && method === 'DELETE') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      await db.deleteAchievementInDb(session.userId, id);
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/interests' && method === 'POST') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req);
      const interest = await db.createInterestInDb(session.userId, body);
      await syncJsonAndCv();
      return sendJson(res, 201, { ok: true, interest });
    }

    if (pathname.startsWith('/api/interests/') && method === 'PUT') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      const body = await readBody(req);
      const interest = await db.updateInterestInDb(session.userId, id, body);
      if (!interest) return sendJson(res, 404, { error: 'Interest not found' });
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true, interest });
    }

    if (pathname.startsWith('/api/interests/') && method === 'DELETE') {
      const session = requireAuth(req, res);
      if (!session) return;
      const id = pathname.split('/').pop();
      await db.deleteInterestInDb(session.userId, id);
      await syncJsonAndCv();
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/upload' && method === 'POST') {
      const session = requireAuth(req, res);
      if (!session) return;
      const body = await readBody(req, 8 * 1024 * 1024);
      const match = String(body.dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!match) return sendJson(res, 400, { error: 'Invalid image format. Use PNG, JPG, WEBP, or GIF.' });
      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const safeName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
      const outPath = path.join(UPLOAD_DIR, safeName);
      fs.writeFileSync(outPath, Buffer.from(match[2], 'base64'));
      return sendJson(res, 200, { ok: true, url: `images/uploads/${safeName}` });
    }

    return serveStatic(req, res, pathname);
  } catch (err) {
    console.error('[SERVER ERROR]', err);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

db.initDatabase()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`[MYSQL] Connected to ${db.DB_HOST}/${db.DB_NAME}`);
      console.log(`Portfolio server running at http://localhost:${PORT}`);
      console.log(`Admin dashboard available at http://localhost:${PORT}/admin.html`);
    });
  })
  .catch((err) => {
    console.error('[MYSQL CONNECTION FAILED]', err.message);
    process.exit(1);
  });
