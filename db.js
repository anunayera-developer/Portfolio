const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

const DB_HOST = process.env.MYSQL_HOST || '127.0.0.1';
const DB_PORT = Number(process.env.MYSQL_PORT || 3306);
const DB_USER = process.env.MYSQL_USER || 'root';
const DB_PASSWORD = process.env.MYSQL_PASSWORD || '';
const DB_NAME = process.env.MYSQL_DATABASE || 'portfolio_db';

const PORTFOLIO_JSON = path.join(__dirname, 'data', 'portfolio.json');

let pool = null;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  if (!password || !salt || !expectedHash) return false;
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
}

function parseJsonCol(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

async function initDatabase() {
  // 1. Ensure database exists
  const adminConn = await mysql.createConnection({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD
  });
  await adminConn.query(
    `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await adminConn.end();

  // 2. Create connection pool
  pool = mysql.createPool({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10
  });

  // 3. Create tables
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(190) NOT NULL UNIQUE,
      password_salt VARCHAR(64) NOT NULL,
      password_hash VARCHAR(256) NOT NULL,
      role VARCHAR(32) NOT NULL DEFAULT 'owner',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS profiles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL UNIQUE,
      greeting VARCHAR(120),
      role_line1 VARCHAR(120),
      role_line2 VARCHAR(120),
      location_city VARCHAR(120),
      location_country VARCHAR(120),
      disciplines_json JSON,
      hero_image VARCHAR(255),
      about_eyebrow_first VARCHAR(80),
      about_eyebrow_second VARCHAR(80),
      about_headline VARCHAR(255),
      about_subheadline TEXT,
      about_bio TEXT,
      education VARCHAR(255),
      college VARCHAR(255),
      school VARCHAR(255),
      degree_period VARCHAR(80),
      graduation_year VARCHAR(32),
      location_full VARCHAR(180),
      email VARCHAR(190),
      phone VARCHAR(64),
      github_url VARCHAR(255),
      linkedin_handle VARCHAR(120),
      skills_json JSON,
      spoken_languages_json JSON,
      stats_json JSON,
      CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id VARCHAR(64) PRIMARY KEY,
      user_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      category VARCHAR(160) NOT NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT,
      image VARCHAR(255),
      focus_title VARCHAR(120),
      focus_tags_json JSON,
      tech_stack VARCHAR(255),
      languages_json JSON,
      repo_url VARCHAR(255),
      live_url VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_projects_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS journey (
      id VARCHAR(64) PRIMARY KEY,
      user_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      number_label VARCHAR(16),
      title VARCHAR(220) NOT NULL,
      description TEXT,
      company VARCHAR(160),
      period VARCHAR(80),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_journey_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS achievements (
      id VARCHAR(64) PRIMARY KEY,
      user_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      title VARCHAR(220) NOT NULL,
      issuer VARCHAR(160),
      year VARCHAR(64),
      description TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_achievements_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS interests (
      id VARCHAR(64) PRIMARY KEY,
      user_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      title VARCHAR(200) NOT NULL,
      description TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_interests_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id VARCHAR(64) PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(190) NOT NULL,
      subject VARCHAR(220),
      message TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_messages_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // 4. Seed initial owner user & portfolio data if empty
  const [userRows] = await pool.query('SELECT id FROM users LIMIT 1');
  let userId;
  if (userRows.length === 0) {
    const { salt, hash } = hashPassword('Anunay@2026');
    const [res] = await pool.query(
      'INSERT INTO users (email, password_salt, password_hash, role) VALUES (?, ?, ?, ?)',
      ['anunaybrini@gmail.com', salt, hash, 'owner']
    );
    userId = res.insertId;
    console.log('[MYSQL] Seeded owner user: anunaybrini@gmail.com');
  } else {
    userId = userRows[0].id;
  }

  const [profRows] = await pool.query('SELECT id FROM profiles WHERE user_id = ?', [userId]);
  if (profRows.length === 0 && fs.existsSync(PORTFOLIO_JSON)) {
    const seed = JSON.parse(fs.readFileSync(PORTFOLIO_JSON, 'utf8'));
    const p = seed.profile || {};

    await pool.query(
      `INSERT INTO profiles (
        user_id, greeting, role_line1, role_line2, location_city, location_country,
        disciplines_json, hero_image, about_eyebrow_first, about_eyebrow_second,
        about_headline, about_subheadline, about_bio, education, college, school,
        degree_period, graduation_year, location_full, email, phone, github_url,
        linkedin_handle, skills_json, spoken_languages_json, stats_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, p.greeting || '', p.roleLine1 || '', p.roleLine2 || '',
        p.locationCity || '', p.locationCountry || '',
        JSON.stringify(p.disciplines || []), p.heroImage || '',
        p.aboutEyebrowFirst || '', p.aboutEyebrowSecond || '',
        p.aboutHeadline || '', p.aboutSubheadline || '', p.aboutBio || '',
        p.education || '', p.college || '', p.school || '',
        p.degreePeriod || '', p.graduationYear || '', p.locationFull || '',
        p.email || '', p.phone || '', p.githubUrl || '', p.linkedinHandle || '',
        JSON.stringify(p.skills || []),
        JSON.stringify(p.spokenLanguages || []),
        JSON.stringify(p.stats || [])
      ]
    );

    for (let i = 0; i < (seed.projects || []).length; i++) {
      const proj = seed.projects[i];
      await pool.query(
        `INSERT IGNORE INTO projects (
          id, user_id, sort_order, category, title, description, image,
          focus_title, focus_tags_json, tech_stack, languages_json, repo_url, live_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          proj.id, userId, i, proj.category || '', proj.title || '', proj.description || '',
          proj.image || '', proj.focusTitle || 'Focus Areas:',
          JSON.stringify(proj.focusTags || []), proj.techStack || '',
          JSON.stringify(proj.languages || []), proj.repoUrl || '', proj.liveUrl || ''
        ]
      );
    }

    for (let i = 0; i < (seed.journey || []).length; i++) {
      const j = seed.journey[i];
      await pool.query(
        `INSERT IGNORE INTO journey (id, user_id, sort_order, number_label, title, description, company, period)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [j.id, userId, i, j.number || '', j.title || '', j.description || '', j.company || '', j.period || '']
      );
    }

    for (let i = 0; i < (seed.achievements || []).length; i++) {
      const a = seed.achievements[i];
      await pool.query(
        `INSERT IGNORE INTO achievements (id, user_id, sort_order, title, issuer, year, description)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [a.id, userId, i, a.title || '', a.issuer || '', a.year || '', a.description || '']
      );
    }

    for (let i = 0; i < (seed.interests || []).length; i++) {
      const item = seed.interests[i];
      await pool.query(
        `INSERT IGNORE INTO interests (id, user_id, sort_order, title, description)
         VALUES (?, ?, ?, ?, ?)`,
        [item.id, userId, i, item.title || '', item.description || '']
      );
    }
    console.log('[MYSQL] Seeded profile, projects, journey, achievements, and interests into portfolio_db');
  }

  return pool;
}

async function getOwnerUser() {
  const [rows] = await pool.query('SELECT * FROM users WHERE role = ? LIMIT 1', ['owner']);
  return rows[0] || null;
}

async function getUserByEmail(email) {
  const [rows] = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [email]);
  return rows[0] || null;
}

async function updateOwnerCredentials(userId, email, newPassword) {
  if (newPassword && newPassword.length >= 6) {
    const { salt, hash } = hashPassword(newPassword);
    await pool.query(
      'UPDATE users SET email = ?, password_salt = ?, password_hash = ? WHERE id = ?',
      [email, salt, hash, userId]
    );
  } else {
    await pool.query('UPDATE users SET email = ? WHERE id = ?', [email, userId]);
  }
}

async function getPortfolioFromDb() {
  const owner = await getOwnerUser();
  if (!owner) return null;
  const userId = owner.id;

  const [profRows] = await pool.query('SELECT * FROM profiles WHERE user_id = ? LIMIT 1', [userId]);
  const pr = profRows[0] || {};
  const profile = {
    greeting: pr.greeting || '',
    roleLine1: pr.role_line1 || '',
    roleLine2: pr.role_line2 || '',
    locationCity: pr.location_city || '',
    locationCountry: pr.location_country || '',
    disciplines: parseJsonCol(pr.disciplines_json, []),
    heroImage: pr.hero_image || '',
    aboutEyebrowFirst: pr.about_eyebrow_first || '',
    aboutEyebrowSecond: pr.about_eyebrow_second || '',
    aboutHeadline: pr.about_headline || '',
    aboutSubheadline: pr.about_subheadline || '',
    aboutBio: pr.about_bio || '',
    education: pr.education || '',
    college: pr.college || '',
    school: pr.school || '',
    degreePeriod: pr.degree_period || '',
    graduationYear: pr.graduation_year || '',
    locationFull: pr.location_full || '',
    email: pr.email || '',
    phone: pr.phone || '',
    githubUrl: pr.github_url || '',
    linkedinHandle: pr.linkedin_handle || '',
    skills: parseJsonCol(pr.skills_json, []),
    spokenLanguages: parseJsonCol(pr.spoken_languages_json, []),
    stats: parseJsonCol(pr.stats_json, [])
  };

  const [projRows] = await pool.query(
    'SELECT * FROM projects WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC',
    [userId]
  );
  const projects = projRows.map(r => ({
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    image: r.image,
    focusTitle: r.focus_title,
    focusTags: parseJsonCol(r.focus_tags_json, []),
    techStack: r.tech_stack || '',
    languages: parseJsonCol(r.languages_json, []),
    repoUrl: r.repo_url || '',
    liveUrl: r.live_url || ''
  }));

  const [jrnRows] = await pool.query(
    'SELECT * FROM journey WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC',
    [userId]
  );
  const journey = jrnRows.map(r => ({
    id: r.id,
    number: r.number_label,
    title: r.title,
    description: r.description,
    company: r.company,
    period: r.period
  }));

  const [achRows] = await pool.query(
    'SELECT * FROM achievements WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC',
    [userId]
  );
  const achievements = achRows.map(r => ({
    id: r.id,
    title: r.title,
    issuer: r.issuer,
    year: r.year,
    description: r.description
  }));

  const [intRows] = await pool.query(
    'SELECT * FROM interests WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC',
    [userId]
  );
  const interests = intRows.map(r => ({
    id: r.id,
    title: r.title,
    description: r.description
  }));

  return { profile, journey, achievements, projects, interests };
}

async function updateProfileInDb(userId, body) {
  const current = (await getPortfolioFromDb()).profile;
  const p = { ...current, ...body };
  await pool.query(
    `UPDATE profiles SET
      greeting = ?, role_line1 = ?, role_line2 = ?, location_city = ?, location_country = ?,
      disciplines_json = ?, hero_image = ?, about_headline = ?, about_subheadline = ?, about_bio = ?,
      education = ?, college = ?, school = ?, degree_period = ?, graduation_year = ?,
      skills_json = ?, stats_json = ?
     WHERE user_id = ?`,
    [
      p.greeting, p.roleLine1, p.roleLine2, p.locationCity, p.locationCountry,
      JSON.stringify(p.disciplines || []), p.heroImage, p.aboutHeadline, p.aboutSubheadline, p.aboutBio,
      p.education, p.college, p.school || '', p.degreePeriod, p.graduationYear,
      JSON.stringify(p.skills || []), JSON.stringify(p.stats || []),
      userId
    ]
  );
  return p;
}

async function createProjectInDb(userId, body) {
  await pool.query('UPDATE projects SET sort_order = sort_order + 1 WHERE user_id = ?', [userId]);
  const proj = {
    id: `proj-${Date.now()}`,
    category: body.category || 'Web Development',
    title: body.title || 'Untitled Project',
    description: body.description || '',
    image: body.image || 'images/project_gym.jpg',
    focusTitle: body.focusTitle || 'Focus Areas:',
    focusTags: Array.isArray(body.focusTags) ? body.focusTags : [],
    techStack: body.techStack || '',
    languages: Array.isArray(body.languages) ? body.languages : [],
    repoUrl: body.repoUrl || '',
    liveUrl: body.liveUrl || ''
  };
  await pool.query(
    `INSERT INTO projects (
      id, user_id, sort_order, category, title, description, image,
      focus_title, focus_tags_json, tech_stack, languages_json, repo_url, live_url
    ) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      proj.id, userId, proj.category, proj.title, proj.description, proj.image,
      proj.focusTitle, JSON.stringify(proj.focusTags), proj.techStack,
      JSON.stringify(proj.languages), proj.repoUrl, proj.liveUrl
    ]
  );
  return proj;
}

async function updateProjectInDb(userId, id, body) {
  const [rows] = await pool.query('SELECT * FROM projects WHERE id = ? AND user_id = ?', [id, userId]);
  if (!rows.length) return null;
  const cur = rows[0];
  const updated = {
    category: body.category ?? cur.category,
    title: body.title ?? cur.title,
    description: body.description ?? cur.description,
    image: body.image ?? cur.image,
    focusTitle: body.focusTitle ?? cur.focus_title,
    focusTags: Array.isArray(body.focusTags) ? body.focusTags : parseJsonCol(cur.focus_tags_json, []),
    techStack: body.techStack ?? cur.tech_stack,
    languages: Array.isArray(body.languages) ? body.languages : parseJsonCol(cur.languages_json, []),
    repoUrl: body.repoUrl ?? cur.repo_url,
    liveUrl: body.liveUrl ?? cur.live_url
  };
  await pool.query(
    `UPDATE projects SET
      category = ?, title = ?, description = ?, image = ?, focus_title = ?,
      focus_tags_json = ?, tech_stack = ?, languages_json = ?, repo_url = ?, live_url = ?
     WHERE id = ? AND user_id = ?`,
    [
      updated.category, updated.title, updated.description, updated.image, updated.focusTitle,
      JSON.stringify(updated.focusTags), updated.techStack, JSON.stringify(updated.languages),
      updated.repoUrl, updated.liveUrl, id, userId
    ]
  );
  return { id, ...updated };
}

async function deleteProjectInDb(userId, id) {
  await pool.query('DELETE FROM projects WHERE id = ? AND user_id = ?', [id, userId]);
}

async function reorderProjectsInDb(userId, ids) {
  for (let i = 0; i < ids.length; i++) {
    await pool.query('UPDATE projects SET sort_order = ? WHERE id = ? AND user_id = ?', [i, ids[i], userId]);
  }
}

async function createJourneyInDb(userId, body) {
  await pool.query('UPDATE journey SET sort_order = sort_order + 1 WHERE user_id = ?', [userId]);
  const item = {
    id: `role-${Date.now()}`,
    number: body.number || '01',
    title: body.title || '',
    description: body.description || '',
    company: body.company || '',
    period: body.period || ''
  };
  await pool.query(
    `INSERT INTO journey (id, user_id, sort_order, number_label, title, description, company, period)
     VALUES (?, ?, 0, ?, ?, ?, ?, ?)`,
    [item.id, userId, item.number, item.title, item.description, item.company, item.period]
  );
  return item;
}

async function updateJourneyInDb(userId, id, body) {
  const [rows] = await pool.query('SELECT * FROM journey WHERE id = ? AND user_id = ?', [id, userId]);
  if (!rows.length) return null;
  const cur = rows[0];
  const u = {
    number: body.number ?? cur.number_label,
    title: body.title ?? cur.title,
    description: body.description ?? cur.description,
    company: body.company ?? cur.company,
    period: body.period ?? cur.period
  };
  await pool.query(
    'UPDATE journey SET number_label = ?, title = ?, description = ?, company = ?, period = ? WHERE id = ? AND user_id = ?',
    [u.number, u.title, u.description, u.company, u.period, id, userId]
  );
  return { id, ...u };
}

async function deleteJourneyInDb(userId, id) {
  await pool.query('DELETE FROM journey WHERE id = ? AND user_id = ?', [id, userId]);
}

async function createAchievementInDb(userId, body) {
  await pool.query('UPDATE achievements SET sort_order = sort_order + 1 WHERE user_id = ?', [userId]);
  const item = {
    id: `ach-${Date.now()}`,
    title: body.title || '',
    issuer: body.issuer || '',
    year: body.year || '',
    description: body.description || ''
  };
  await pool.query(
    'INSERT INTO achievements (id, user_id, sort_order, title, issuer, year, description) VALUES (?, ?, 0, ?, ?, ?, ?)',
    [item.id, userId, item.title, item.issuer, item.year, item.description]
  );
  return item;
}

async function updateAchievementInDb(userId, id, body) {
  const [rows] = await pool.query('SELECT * FROM achievements WHERE id = ? AND user_id = ?', [id, userId]);
  if (!rows.length) return null;
  const cur = rows[0];
  const u = {
    title: body.title ?? cur.title,
    issuer: body.issuer ?? cur.issuer,
    year: body.year ?? cur.year,
    description: body.description ?? cur.description
  };
  await pool.query(
    'UPDATE achievements SET title = ?, issuer = ?, year = ?, description = ? WHERE id = ? AND user_id = ?',
    [u.title, u.issuer, u.year, u.description, id, userId]
  );
  return { id, ...u };
}

async function deleteAchievementInDb(userId, id) {
  await pool.query('DELETE FROM achievements WHERE id = ? AND user_id = ?', [id, userId]);
}

async function createInterestInDb(userId, body) {
  const [cntRows] = await pool.query('SELECT COUNT(*) AS cnt FROM interests WHERE user_id = ?', [userId]);
  const item = {
    id: `int-${Date.now()}`,
    title: body.title || '',
    description: body.description || ''
  };
  await pool.query(
    'INSERT INTO interests (id, user_id, sort_order, title, description) VALUES (?, ?, ?, ?, ?)',
    [item.id, userId, cntRows[0].cnt, item.title, item.description]
  );
  return item;
}

async function updateInterestInDb(userId, id, body) {
  const [rows] = await pool.query('SELECT * FROM interests WHERE id = ? AND user_id = ?', [id, userId]);
  if (!rows.length) return null;
  const cur = rows[0];
  const u = {
    title: body.title ?? cur.title,
    description: body.description ?? cur.description
  };
  await pool.query('UPDATE interests SET title = ?, description = ? WHERE id = ? AND user_id = ?', [u.title, u.description, id, userId]);
  return { id, ...u };
}

async function deleteInterestInDb(userId, id) {
  await pool.query('DELETE FROM interests WHERE id = ? AND user_id = ?', [id, userId]);
}

async function getMessagesFromDb(userId) {
  const [rows] = await pool.query('SELECT * FROM messages WHERE user_id = ? ORDER BY created_at DESC', [userId]);
  return rows;
}

async function createMessageInDb(body) {
  const owner = await getOwnerUser();
  if (!owner) return null;
  const id = `msg-${Date.now()}`;
  await pool.query(
    'INSERT INTO messages (id, user_id, name, email, subject, message) VALUES (?, ?, ?, ?, ?, ?)',
    [
      id,
      owner.id,
      String(body.name || '').slice(0, 120),
      String(body.email || '').slice(0, 190),
      String(body.subject || '').slice(0, 220),
      String(body.message || '').slice(0, 5000)
    ]
  );
  return id;
}

async function deleteMessageInDb(userId, id) {
  await pool.query('DELETE FROM messages WHERE id = ? AND user_id = ?', [id, userId]);
}

module.exports = {
  DB_NAME,
  DB_HOST,
  initDatabase,
  verifyPassword,
  getOwnerUser,
  getUserByEmail,
  updateOwnerCredentials,
  getPortfolioFromDb,
  updateProfileInDb,
  createProjectInDb,
  updateProjectInDb,
  deleteProjectInDb,
  reorderProjectsInDb,
  createJourneyInDb,
  updateJourneyInDb,
  deleteJourneyInDb,
  createAchievementInDb,
  updateAchievementInDb,
  deleteAchievementInDb,
  createInterestInDb,
  updateInterestInDb,
  deleteInterestInDb,
  getMessagesFromDb,
  createMessageInDb,
  deleteMessageInDb
};
