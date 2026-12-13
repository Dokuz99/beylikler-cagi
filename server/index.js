// BEYLİKLER ÇAĞI - 1. Adım: beylikler ve doğa yapısı
// Bu sürümde oyun mantığı yok; beyliklerin ve doğal kaynakların
// veritabanında hazır olmasını sağlar ve listeler.
const express = require('express');
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.use(express.json());

const wrap = fn => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) {
    console.error(e.message);
    res.status(400).json({ hata: e.message });
  }
};

// Beylikler: kendi özellikleri ve doğa yapısı ile birlikte
app.get('/api/beylikler', wrap(async () => {
  const { rows: beylikler } = await pool.query(
    `SELECT id, ad, aciklama, kiyi, orman, sayginlik, hazine, renk, konum_x, konum_y
       FROM beyliks ORDER BY id`);

  for (const b of beylikler) {
    const { rows: kaynaklar } = await pool.query(
      `SELECT tip, urun_id, verim, tukendi FROM kaynaklar
        WHERE beylik_id=$1 ORDER BY tip, urun_id`, [b.id]);
    const { rows: urunler } = await pool.query(
      `SELECT i.id, i.ad, i.simge, i.kategori, i.agirlik
         FROM kaynaklar k JOIN items i ON i.id = k.urun_id
        WHERE k.beylik_id=$1 ORDER BY i.ad`, [b.id]);
    b.dogal_kaynaklar = kaynaklar.map(k => ({
      tip: k.tip, urun: k.urun_id, verim: k.verim, tukendi: k.tukendi
    }));
    b.uretilen_urunler = urunler;
    b.ozellikler = {
      deniz: b.kiyi,          // balık tutulabilir
      orman: b.orman,         // ağaç kesilebilir
      madenler: kaynaklar.filter(k => k.tip === 'maden').map(k => k.urun_id)
    };
  }
  return { beylikler, oyun: 'Beylikler Çağı', adim: 'beylikler ve doğa yapısı' };
}));

// Ürün kataloğu
app.get('/api/urunler', wrap(async () => ({
  urunler: (await pool.query(
    `SELECT id, ad, simge, kategori, agirlik FROM items ORDER BY kategori, ad`)).rows
})));

// Oyun ayarları
app.get('/api/ayarlar', wrap(async () => ({
  ayarlar: (await pool.query(
    `SELECT key, value, note FROM game_config ORDER BY key`)).rows
})));

// Sağlık kontrolü
app.get('/', (_req, res) => res.json({ durum: 'calisiyor', oyun: 'Beylikler Çağı' }));

// --- Veritabanı kurulumu ---------------------------------------------------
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
      const sql = fs.readFileSync(path.join(__dirname, '..', 'db', f), 'utf8');
      await pool.query(sql);
      console.log(f + ' çalıştırıldı.');
    }
  }
  // Eksik beylik varsa tamamla (şema sonradan güncellenirse)
  const { rows: sayi } = await pool.query(`SELECT COUNT(*) AS n FROM beyliks`);
  if (Number(sayi[0].n) < 3) {
    const seed = fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8');
    await pool.query(seed);
    console.log('Eksik beylikler tamamlandı.');
  }
  const { rows: son } = await pool.query(
    `SELECT ad, kiyi, orman, sayginlik FROM beyliks ORDER BY id`);
  console.log('Beylikler: ' + son.map(b =>
    `${b.ad} (deniz:${b.kiyi ? 'var' : 'yok'}, orman:${b.orman ? 'var' : 'yok'})`).join(' | '));
  console.log('Üç beylik ve doğa yapısı hazır.');
}

const PORT = process.env.PORT || 3000;
kur()
  .then(() => app.listen(PORT, () => console.log('Beylikler Çağı :' + PORT)))
  .catch(e => {
    console.error('Veritabanı kurulamadı:', e.message || '(mesaj yok)');
    console.error('Hata kodu:', e.code || '-');
    process.exit(1);
  });
