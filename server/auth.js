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

    // Başlangıç akçesi ayarlardan okunur (varsayılan 100)
    let akce = 100;
    try {
      const { rows: a } = await c.query(
        `SELECT value FROM game_config WHERE key = 'baslangic_akce'`);
      if (a.length) akce = Number(String(a[0].value).replace(/^"|"$/g, '')) || 100;
    } catch { akce = 100; }

    // Özellikler sıfırdan başlar (guc, zeka, karizma = 0)
    const { rows: yeni } = await c.query(
      `INSERT INTO players (username, password_hash, beylik_id, bulundugu_beylik, akce,
                            guc, zeka, karizma, karin)
       VALUES ($1,$2,$3,$3,$4,0,0,0,0)
       RETURNING id, username, beylik_id, akce, guc, zeka, karizma, karin`,
      [username, hash, beylikId, akce]);
    const p = yeni[0];

    // --- Başlangıç paketi: her yeni oyuncuya verilir ---
    // Ürünler katalogda yoksa ekle
    await c.query(
      `INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
         ('ekmek',  'Ekmek',       '🍞', 'yiyecek',  1),
         ('balta',  'Demir Balta', '🪓', 'alet',     2),
         ('kazma',  'Kazma',       '⛏️', 'alet',     2),
         ('olta',   'Olta',        '🎣', 'alet',     1),
         ('cadir_esya','Çadır',    '⛺', 'konut',  100)
       ON CONFLICT (id) DO NOTHING`);

    // Aletler: balta, kazma, olta — her biri 1 adet
    await c.query(
      `INSERT INTO inventory (player_id, item_id, qty)
       SELECT $1, v.item_id, 1
       FROM (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
       ON CONFLICT (player_id, item_id) DO NOTHING`, [p.id]);

    // Yiyecek ve konut
    let ekmek = 2;
    try {
      const { rows: e } = await c.query(
        `SELECT value FROM game_config WHERE key = 'baslangic_ekmek'`);
      if (e.length) ekmek = Number(String(e[0].value).replace(/^"|"$/g, '')) || 2;
    } catch { ekmek = 2; }

    await c.query(
      `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,'ekmek',$2)
       ON CONFLICT (player_id, item_id) DO NOTHING`, [p.id, ekmek]);
    await c.query(
      `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,'cadir_esya',1)
       ON CONFLICT (player_id, item_id) DO NOTHING`, [p.id]);

    // Pazara ürün ekleme işi kayıt anına bağlı değildir; oyundaki
    // "Pazarı doldur" düğmesinden veya şema dosyalarından yapılır.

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
