// BEYLİKLER ÇAĞI - Beylikler, doğa, envanter, beylik işleri ve pazar
const express = require('express');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const inv = require('./inventory');
const isler = require('./isler');
const doga = require('./doga');
const pazar = require('./pazar');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.use(express.json());

// Giriş gerektirmeyen adresler
const ACIK = new Set(['/api/kayit', '/api/giris', '/api/beylikler', '/api/urunler', '/api/ayarlar']);
app.use((req, res, next) => {
  if (!req.path.startsWith('/api') || ACIK.has(req.path)) return next();
  return auth.requireAuth(req, res, next);
});

const wrap = fn => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    console.error('HATA:', e.message);
    res.status(400).json({ hata: e.message });
  }
};
const uid = r => r.user.id;

// --- BEYLİKLER --------------------------------------------------------------
app.get('/api/beylikler', wrap(async () => {
  const { rows: beylikler } = await pool.query(
    `SELECT id, ad, aciklama, kiyi, orman, sayginlik, hazine, renk, konum_x, konum_y
       FROM beyliks ORDER BY id`);
  for (const b of beylikler) {
    const { rows: kaynaklar } = await pool.query(
      `SELECT k.tip, k.urun_id, k.verim, k.tukendi, i.ad, i.simge, i.kategori
         FROM kaynaklar k JOIN items i ON i.id = k.urun_id
        WHERE k.beylik_id=$1 ORDER BY k.tip, i.ad`, [b.id]);
    const { rows: oyuncu } = await pool.query(
      `SELECT COUNT(*) AS n FROM players WHERE beylik_id=$1`, [b.id]);
    b.dogal_kaynaklar = kaynaklar;
    b.oyuncu_sayisi = Number(oyuncu[0].n);
    b.ozellikler = {
      deniz: b.kiyi,
      orman: b.orman,
      madenler: kaynaklar.filter(k => k.tip === 'maden').map(k => k.urun_id)
    };
  }
  return { beylikler, oyun: 'Beylikler Çağı' };
}));

app.get('/api/urunler', wrap(async () => ({
  urunler: (await pool.query(
    `SELECT id, ad, simge, kategori, agirlik FROM items ORDER BY kategori, ad`)).rows
})));

app.get('/api/ayarlar', wrap(async () => ({
  ayarlar: (await pool.query(
    `SELECT key, value, note FROM game_config ORDER BY key`)).rows
})));

// --- GİRİŞ / KAYIT ----------------------------------------------------------
app.post('/api/kayit', wrap(async r => {
  const { username, password, beylikId } = r.body;
  return auth.register(pool, String(username || ''), String(password || ''), Number(beylikId));
}));

app.post('/api/giris', wrap(async r => {
  const { username, password } = r.body;
  return auth.login(pool, String(username || ''), String(password || ''));
}));

app.get('/api/ben', wrap(async r => {
  const { rows: [p] } = await pool.query(
    `SELECT p.id, p.username, p.akce, p.guc, p.zeka, p.karizma,
            b.id AS beylik_id, b.ad AS beylik, b.kiyi, b.orman, b.sayginlik, b.hazine
       FROM players p JOIN beyliks b ON b.id = p.beylik_id
      WHERE p.id=$1`, [uid(r)]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return { player: p };
}));

// --- ENVANTER ---------------------------------------------------------------
app.get('/api/envanter', wrap(async r => {
  const c = await pool.connect();
  try { return await inv.listele(c, uid(r)); }
  finally { c.release(); }
}));

// --- DOĞA: herkesin yapabildiği işler ---------------------------------------
app.get('/api/doga', wrap(async r => doga.durum(pool, uid(r))));
app.post('/api/doga/basla', wrap(async r => doga.basla(pool, uid(r), String(r.body.tip || ''))));
app.post('/api/doga/topla', wrap(async r => doga.topla(pool, uid(r), Number(r.body.calismaId))));

// --- BEYLİK İŞ İLANLARI -----------------------------------------------------
app.get('/api/ilanlar', wrap(async r => isler.ilanlar(pool, uid(r))));
app.post('/api/ilanlar/ac', wrap(async r => isler.ilanAc(pool, uid(r), r.body || {})));
app.post('/api/ilanlar/gir', wrap(async r => isler.iseGir(pool, uid(r), Number(r.body.ilanId))));
app.post('/api/ilanlar/bitir', wrap(async r => isler.bitir(pool, uid(r), Number(r.body.calismaId))));

// --- PAZAR ------------------------------------------------------------------
app.get('/api/pazar', wrap(async r => pazar.liste(pool, uid(r))));
app.post('/api/pazar/beylik-sat', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return pazar.beylikSat(pool, uid(r), String(itemId || ''), fiyat, adet);
}));
app.post('/api/pazar/oyuncu-sat', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return pazar.oyuncuSat(pool, uid(r), String(itemId || ''), fiyat, adet);
}));
app.post('/api/pazar/al', wrap(async r => {
  const { itemId, fiyat, adet } = r.body;
  return pazar.al(pool, uid(r), String(itemId || ''), fiyat, adet);
}));
app.post('/api/pazar/geri', wrap(async r => pazar.geriCek(pool, uid(r), Number(r.body.ilanId))));

// Arayüzü sun
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.get(/^\/(?!api).*/, (_req, res) =>
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// --- VERİTABANI -------------------------------------------------------------
async function kur() {
  if (!process.env.DATABASE_URL) {
    console.error('HATA: DATABASE_URL tanımlı değil. Railway > sunucu > Variables ekranında ekleyin.');
    process.exit(1);
  }
  const { rows } = await pool.query(`SELECT to_regclass('public.beyliks') AS t`);
  if (rows[0].t) {
    console.log('Veritabanı kurulu.');
  } else {
    for (const f of ['schema.sql', 'seed.sql']) {
      await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8'));
      console.log(f + ' çalıştırıldı.');
    }
  }
  for (const f of ['schema_v2.sql', 'schema_v3.sql']) {
    await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8'));
    console.log(f + ' uygulandı.');
  }

  const { rows: sayi } = await pool.query(`SELECT COUNT(*) AS n FROM beyliks`);
  if (Number(sayi[0].n) < 3) {
    await pool.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8'));
    console.log('Eksik beylikler tamamlandı.');
  }
  const { rows: son } = await pool.query(
    `SELECT ad, kiyi, orman, hazine FROM beyliks ORDER BY id`);
  console.log('Beylikler: ' + son.map(b =>
    `${b.ad} (deniz:${b.kiyi ? 'var' : 'yok'}, orman:${b.orman ? 'var' : 'yok'}, kasa:${b.hazine})`
  ).join(' | '));
  console.log('Beyliklere balta ve kazma verildi.');
}

const PORT = process.env.PORT || 3000;
kur()
  .then(() => app.listen(PORT, () => console.log('Beylikler Çağı :' + PORT)))
  .catch(e => {
    console.error('Veritabanı kurulamadı:', e.message || '(mesaj yok)');
    console.error('Hata kodu:', e.code || '-');
    process.exit(1);
  });
