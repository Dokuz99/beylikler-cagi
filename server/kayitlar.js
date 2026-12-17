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

  return tx(pool, async c => {
    let etkilenen = 0;
    if (yontem === 'sil') {
      const r = await c.query(`DELETE FROM ${t.tablo}`);
      etkilenen = r.rowCount || 0;
    } else {
      // Gizle: arşiv bayrağı varsa işaretle, yoksa gizlenecek alan arayalım.
      try {
        const r = await c.query(`UPDATE ${t.tablo} SET gizli = TRUE WHERE gizli = FALSE`);
        etkilenen = r.rowCount || 0;
      } catch (e) {
        throw new Error(`${t.ad} için "gizle" desteklenmiyor; silmeyi kullan`);
      }
    }
    // İşlem kaydı: kim, ne zaman, ne kadar kayıt
    await c.query(
      `INSERT INTO admin_log (player_id, islem, detay)
       VALUES ($1, $2, $3)`,
      [playerId, 'kayit_temizle',
       `${t.ad} · ${yontem} · ${etkilenen} kayıt`]).catch(() => {});
    return { tur: t.ad, yontem, etkilenen };
  });
}

module.exports = { TURLER, durum, temizle };
