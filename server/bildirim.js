// BEYLİKLER ÇAĞI - Bildirimler
// Üç tür: islem (oyuncunun kendi işleri), beylik (beylik bildirileri),
// admin (duyurular). Hepsine tek yerden erişilir.
const inv = require('./inventory');
const { ayar, sayi, duz } = inv;

// Bildirim ekle (transaction içinden çağrılır)
// playerId null verilirse beylik geneli bildirim olur.
async function ekle(c, { playerId = null, beylikId = null, tur = 'islem', baslik, mesaj = '' }) {
  // Beylik duyuruları oyunculara GÖSTERİLMEZ. Kayıt tutulur (divan ve bey
  // işlem listesinde görünür) ama oyuncunun bildirim kutusuna düşmez.
  if (tur === 'beylik' && !playerId) return;

  const acikAnahtar = tur === 'beylik' ? 'bildirim_beylik' : 'bildirim_islemler';
  const acik = duz(await ayar(c, acikAnahtar, 'true')) === 'true';
  if (!acik && tur !== 'admin') return;
  await c.query(
    `INSERT INTO bildirimler (player_id, beylik_id, tur, baslik, mesaj)
     VALUES ($1,$2,$3,$4,$5)`,
    [playerId, beylikId, tur, baslik, mesaj]);
}

// Oyuncunun gördüğü bildirimler: kendi bildirimleri + beyliğinin bildirileri
// + beylik geneli admin duyuruları
async function listele(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    const limit = sayi(duz(await ayar(c, 'bildirim_sayisi', 30)));
    const { rows } = await c.query(
      // Beylik duyuruları (player_id IS NULL) oyuncuya gösterilmez.
      `SELECT id, tur, baslik, mesaj, okundu, at FROM bildirimler
        WHERE (player_id = $1)
           OR (player_id IS NULL AND beylik_id IS NULL AND tur = 'admin')
        ORDER BY at DESC LIMIT $3`,
      [playerId, p.beylik_id, limit]);
    const { rows: [sayi2] } = await c.query(
      `SELECT COUNT(*) AS n FROM bildirimler
        WHERE okundu = FALSE
          AND ((player_id = $1)
            OR (player_id IS NULL AND beylik_id IS NULL AND tur = 'admin'))`,
      [playerId, p.beylik_id]);
    return { bildirimler: rows, okunmamis: Number(sayi2.n) };
  } finally { c.release(); }
}

// Tümünü okundu işaretle
async function okundu(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    await c.query(
      `UPDATE bildirimler SET okundu = TRUE
        WHERE okundu = FALSE
          AND ((player_id = $1)
            OR (player_id IS NULL AND beylik_id = $2)
            OR (player_id IS NULL AND beylik_id IS NULL AND tur = 'admin'))`,
      [playerId, p.beylik_id]);
    return { ok: true };
  } finally { c.release(); }
}

// Admin/beylik duyurusu gönder (beyliğe kayıtlı herkes kullanabilir; divan gelince daraltılır)
async function duyuru(pool, playerId, baslik, mesaj, tur = 'beylik') {
  if (!baslik || !String(baslik).trim()) throw new Error('Duyuru başlığı boş olamaz');
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    await ekle(c, {
      playerId: null, beylikId: tur === 'admin' ? null : p.beylik_id,
      tur, baslik: String(baslik).slice(0, 120), mesaj: String(mesaj || '').slice(0, 500)
    });
    return { gonderildi: true };
  } finally { c.release(); }
}

module.exports = { ekle, listele, okundu, duyuru };
