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

function requireAuth(req, res, next) {
  const h = req.header('authorization') || '';
  const raw = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!raw) return res.status(401).json({ hata: 'Giriş yapmalısın' });
  try { req.user = jwt.verify(raw, secret()); next(); }
  catch { res.status(401).json({ hata: 'Oturum geçersiz, tekrar giriş yap' }); }
}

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

    const b = await c.query('SELECT id, ad FROM beyliks WHERE id=$1', [beylikId]);
    if (!b.rowCount) throw new Error('Beylik bulunamadı');

    const { rows: yeni } = await c.query(
      `INSERT INTO players (username, password_hash, beylik_id, bulundugu_beylik)
       VALUES ($1,$2,$3,$3)
       RETURNING id, username, beylik_id, akce, guc, zeka, karizma`, [username, hash, beylikId]);
    const p = yeni[0];

    // Başlangıç: çadır eşyası
    await c.query(
      `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,'cadir_esya',1)
       ON CONFLICT (player_id, item_id) DO NOTHING`, [p.id]);

    // Yeni oyuncu için pazarda satışa hazır temel ürünler:
    // ekmek, balta, kazma, olta — her biri 10 akçe, 1 adet.
    try {
      await c.query(
        `INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
           ('ekmek','Ekmek','🍞','yiyecek',1),
           ('balta','Demir Balta','🪓','alet',2),
           ('kazma','Kazma','⛏️','alet',2),
           ('olta','Olta','🎣','alet',1)
         ON CONFLICT (id) DO NOTHING`);
      await c.query(
        `INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
         SELECT $1, 'beylik', v.item_id, 10, 1
         FROM (VALUES ('ekmek'),('balta'),('kazma'),('olta')) AS v(item_id)
         WHERE NOT EXISTS (
           SELECT 1 FROM pazar p
            WHERE p.beylik_id=$1 AND p.satici='beylik' AND p.item_id=v.item_id)`,
        [beylikId]);
    } catch (e) {
      console.error('Pazar başlangıç ürünleri eklenemedi:', e.message);
    }

    return { player: p, token: token(p) };
  });
}

async function login(pool, username, password) {
  const { rows } = await pool.query(
    `SELECT id, username, beylik_id, akce, guc, zeka, karizma, password_hash
       FROM players WHERE lower(username)=lower($1)`, [username]);
  const p = rows[0];
  const sahte = '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
  const ok = await bcrypt.compare(password, p ? p.password_hash : sahte);
  if (!p || !ok) throw new Error('Kullanıcı adı veya şifre hatalı');
  delete p.password_hash;
  return { player: p, token: token(p) };
}

module.exports = { register, login, requireAuth };
