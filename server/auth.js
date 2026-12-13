// BEYLİKLER ÇAĞI - Kayıt, giriş ve oturum
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

function secret() {
  if (!process.env.JWT_SECRET) {
    console.error('HATA: JWT_SECRET tanımlı değil. Railway > sunucu > Variables ekranında ekleyin.');
    process.exit(1);
  }
  return process.env.JWT_SECRET;
}

const token = (o) => jwt.sign({ id: o.id, beylik: o.beylik_id }, secret(), { expiresIn: '7d' });

// Her istekte jetonu okur; yoksa ya da geçersizse isteği reddeder
function requireAuth(req, res, next) {
  const h = req.header('authorization') || '';
  const raw = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!raw) return res.status(401).json({ hata: 'Giriş yapmalısın' });
  try { req.user = jwt.verify(raw, secret()); next(); }
  catch { res.status(401).json({ hata: 'Oturum geçersiz, tekrar giriş yap' }); }
}

// Aynı kullanıcı adıyla eşzamanlı kayıt olmasın diye danışma kilidi
async function withLock(pool, key, fn) {
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(hashtext($1))', [key]);
    return await fn(c);
  } finally {
    try { await c.query('SELECT pg_advisory_unlock(hashtext($1))', [key]); } catch {}
    c.release();
  }
}

async function register(pool, username, password, beylikId) {
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username))
    throw new Error('Kullanıcı adı 3-20 karakter olmalı; sadece harf, rakam ve _ kullan');
  if (!password || password.length < 6)
    throw new Error('Şifre en az 6 karakter olmalı');

  const hash = await bcrypt.hash(password, 10);
  return withLock(pool, username.toLowerCase(), async c => {
    const dup = await c.query('SELECT 1 FROM players WHERE lower(username)=lower($1)', [username]);
    if (dup.rowCount) throw new Error('Bu kullanıcı adı alınmış');

    const b = await c.query('SELECT id FROM beyliks WHERE id=$1', [beylikId]);
    if (!b.rowCount) throw new Error('Beylik bulunamadı');

    const { rows: yeni } = await c.query(
      `INSERT INTO players (username, password_hash, beylik_id)
       VALUES ($1,$2,$3)
       RETURNING id, username, beylik_id, akce, guc, zeka, karizma`, [username, hash, beylikId]);
    const p = yeni[0];
    return { player: p, token: token(p) };
  });
}

async function login(pool, username, password) {
  const { rows } = await pool.query(
    `SELECT id, username, beylik_id, akce, guc, zeka, karizma, password_hash
       FROM players WHERE lower(username)=lower($1)`, [username]);
  const p = rows[0];
  // Kayıtlı olmayan kullanıcıda da karşılaştırma yapılır: yanıt süresinden
  // "bu kullanıcı var mı" bilgisi sızmasın
  const sahte = '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
  const ok = await bcrypt.compare(password, p ? p.password_hash : sahte);
  if (!p || !ok) throw new Error('Kullanıcı adı veya şifre hatalı');
  delete p.password_hash;
  return { player: p, token: token(p) };
}

module.exports = { register, login, requireAuth };
