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

async function register(pool, username, password, beylikId, cinsiyet = 'erkek') {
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

    // Başlangıç akçesi ayarlardan okunur (varsayılan 50)
    let akce = 60;
    try {
      const { rows: a } = await c.query(
        `SELECT value FROM game_config WHERE key = 'baslangic_akce'`);
      if (a.length) akce = Number(String(a[0].value).replace(/^"|"$/g, '')) || 60;
    } catch { akce = 60; }

    // Cinsiyet: kayıt sırasında seçilir; karakter figürü buna göre çizilir
    const cin = ['erkek', 'kadin'].includes(String(cinsiyet)) ? String(cinsiyet) : 'erkek';

    // Özellikler sıfırdan başlar (guc, zeka, karizma = 0)
    const { rows: yeni } = await c.query(
      `INSERT INTO players (username, password_hash, beylik_id, bulundugu_beylik, akce,
                            guc, zeka, karizma, karin, cinsiyet)
       VALUES ($1,$2,$3,$3,$4,0,0,0,0,$5)
       RETURNING id, username, beylik_id, akce, guc, zeka, karizma, karin, cinsiyet`,
      [username, hash, beylikId, akce, cin]);
    const p = yeni[0];

    // --- Başlangıç paketi: 2 ekmek ve çadır. Başka bir şey verilmez. ---
    // Ürünler katalogda yoksa ekle
    await c.query(
      `INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
         ('ekmek',  'Ekmek', '🍞', 'yiyecek', 1),
         ('cadir_esya','Çadır', '⛺', 'konut', 100)
       ON CONFLICT (id) DO NOTHING`);

    // Aletler envantere verilmez: kazma ve balta yalnızca beylik envanterinde
    // bulunur ve beylik ilanlarıyla ödünç alınır.

    // Yiyecek ve konut
    let ekmek = 3;
    try {
      const { rows: e } = await c.query(
        `SELECT value FROM game_config WHERE key = 'baslangic_ekmek'`);
      if (e.length) ekmek = Number(String(e[0].value).replace(/^"|"$/g, '')) || 3;
    } catch { ekmek = 3; }

    await c.query(
      `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,'ekmek',$2)
       ON CONFLICT (player_id, item_id) DO UPDATE SET qty = EXCLUDED.qty`, [p.id, ekmek]);
    await c.query(
      `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,'cadir_esya',1)
       ON CONFLICT (player_id, item_id) DO UPDATE SET qty = 1`, [p.id]);

    // Pazar boş başlar; ürünler oyuncuların satışlarıyla dolar.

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
