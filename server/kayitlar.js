// BEYLİKLER ÇAĞI · KAYIT TEMİZLİĞİ
// Admin panelinden seçilen kayıt türlerini siler veya gizler.
// Her tür ayrı: yanlışlıkla hepsi birden silinmesin.
const inv = require('./inventory');
const { tx } = inv;

// Silinebilen kayıt türleri: tablo · ad · kaç kayıt olduğunu sayan sorgu
const TURLER = [
  { key: 'han_sohbet',  ad: 'Han sohbeti',           tablo: 'han_sohbet',
    sayim: 'SELECT COUNT(*) AS n FROM han_sohbet' },
  { key: 'yol_sohbet',  ad: 'Yol sohbeti',           tablo: 'yol_sohbet',
    sayim: 'SELECT COUNT(*) AS n FROM yol_sohbet' },
  { key: 'davalar',     ad: 'Kadı davaları',         tablo: 'davalar',
    sayim: 'SELECT COUNT(*) AS n FROM davalar' },
  { key: 'hukuk',       ad: 'Kadı kararları',        tablo: 'hukuk',
    sayim: 'SELECT COUNT(*) AS n FROM hukuk' },
  { key: 'bildirimler', ad: 'Bildirimler',           tablo: 'bildirimler',
    sayim: 'SELECT COUNT(*) AS n FROM bildirimler' },
  { key: 'sayginlik_log', ad: 'Saygınlık kayıtları', tablo: 'sayginlik_log',
    sayim: 'SELECT COUNT(*) AS n FROM sayginlik_log' },
  { key: 'admin_log',   ad: 'İşlem kaydı',           tablo: 'admin_log',
    sayim: 'SELECT COUNT(*) AS n FROM admin_log' },
  { key: 'han',         ad: 'Han şikâyetleri',       tablo: 'han',
    sayim: 'SELECT COUNT(*) AS n FROM han' },
  { key: 'haydutluk',   ad: 'Haydutluk kayıtları',   tablo: 'haydutluk',
    sayim: 'SELECT COUNT(*) AS n FROM haydutluk' },
  { key: 'calismalar',  ad: 'Bitmiş çalışmalar',     tablo: 'calismalar',
    sayim: "SELECT COUNT(*) AS n FROM calismalar WHERE teslim = TRUE" },
];

// Türü bul
function turBul(key) {
  return TURLER.find(t => t.key === key) || null;
}

// Kaç kayıt var: panelde gösterilir
async function durum(pool) {
  const c = await pool.connect();
  try {
    const out = [];
    for (const t of TURLER) {
      let adet = 0;
      try {
        const { rows: [r] } = await c.query(t.sayim);
        adet = Number(r ? r.n : 0) || 0;
      } catch (e) { if (e.code !== '42P01') throw e; }  // tablo yoksa 0
      out.push({ key: t.key, ad: t.ad, adet });
    }
    return { turler: out };
  } finally { c.release(); }
}

// Temizle: 'sil' tabloyu boşaltır, 'gizle' yalnızca işaretler
async function temizle(pool, playerId, key, yontem = 'sil') {
  const t = turBul(key);
  if (!t) throw new Error('Bilinmeyen kayıt türü');
  if (!['sil', 'gizle'].includes(yontem)) throw new Error('Geçersiz yöntem');

  // Silme işlemi tek başına yapılır: işlem kaydı yazılamazsa bile
  // silinen kayıtlar geri alınmasın.
  const c = await pool.connect();
  let etkilenen = 0;
  try {
    if (yontem === 'sil') {
      const r = await c.query(`DELETE FROM ${t.tablo}`);
      etkilenen = Number(r.rowCount) || 0;
    } else {
      const r = await c.query(`UPDATE ${t.tablo} SET gizli = TRUE WHERE gizli = FALSE`)
        .catch(() => { throw new Error(`${t.ad} için "gizle" desteklenmiyor; silmeyi kullan`); });
      etkilenen = Number(r.rowCount) || 0;
    }
  } finally { c.release(); }

  // İşlem kaydı ayrı bağlantıda; başarısız olsa da silme geri alınmaz.
  try {
    const c2 = await pool.connect();
    try {
      await c2.query(
        `INSERT INTO admin_log (player_id, islem, detay)
         VALUES ($1, $2, $3)`,
        [playerId, 'kayit_temizle',
         `${t.ad} · ${yontem} · ${etkilenen} kayıt`]);
    } finally { c2.release(); }
  } catch { /* kayıt yazılamadı: silme yine de geçerli */ }

  return { tur: t.ad, yontem, etkilenen };
}


// OYUNU SIFIRLA: tum oyun kayitlarini siler, beylik ve oyuncular kalir.
// Ardindan her beylige baslangic urunleri ve akce dagitilir.
const BASLANGIC_URUNLER = ['bugday', 'misir', 'olta', 'kazma', 'balta', 'bicak', 'et', 'ekmek'];

async function sifirla(pool) {
  // Her tablo kendi baglantisinda silinir: biri yabanci anahtara takilsa
  // bile digerlerini durdurmaz.
  const tablolar = ['han_sohbet', 'yol_sohbet', 'beylik_onay_mesaj', 'beylik_onay',
    'davalar', 'hukuk', 'bildirimler', 'han', 'haydutluk', 'sayginlik_log',
    'admin_log', 'pazar', 'calismalar', 'hayvanlar', 'agillar', 'tarlalar',
    'inventory', 'beylik_hayvan', 'beylik_envanter'];
  const silinen = {}, hatalar = {};
  for (const t of tablolar) {
    const c = await pool.connect();
    try {
      const r = await c.query(`DELETE FROM ${t}`);
      silinen[t] = r.rowCount;
    } catch (e) { silinen[t] = 0; hatalar[t] = e.message; }
    finally { c.release(); }
  }

  // DEPO: once stok sifirlanir, sonra cadir kayitlari silinir
  {
    const c0 = await pool.connect();
    try {
      await c0.query('UPDATE depo SET adet = 0').catch(e => { hatalar.depo = e.message; });
      const r = await c0.query('DELETE FROM depo').catch(e => {
        hatalar.depoSil = e.message; return null;
      });
      silinen.depo = r ? r.rowCount : 0;
    } finally { c0.release(); }
  }

  // Beylik deposu: her beylige sekiz urunden 50'ser adet, hazinesine 200 akce
  const urunler = ['bugday', 'misir', 'olta', 'kazma', 'balta', 'bicak', 'et', 'ekmek'];
  const c2 = await pool.connect();
  let beylikSayi = 0;
  try {
    const { rows: bl } = await c2.query('SELECT id FROM beyliks');
    beylikSayi = bl.length;
    for (const b of bl) {
      for (const u of urunler) {
        await c2.query(
          `INSERT INTO beylik_envanter (beylik_id, item_id, qty) VALUES ($1,$2,50)
           ON CONFLICT (beylik_id, item_id) DO UPDATE SET qty = 50`,
          [b.id, u]).catch(e => { hatalar['envanter:' + u] = e.message; });
      }
      await c2.query('UPDATE beyliks SET hazine = 200 WHERE id=$1', [b.id]).catch(() => {});
    }
    // Agillar bos kaldiysa oyuncular yine kurabilsin diye kisit yok
  } finally { c2.release(); }

  return { beylik: beylikSayi, silinen, hatalar };
}

module.exports = { TURLER, durum, temizle, sifirla };
