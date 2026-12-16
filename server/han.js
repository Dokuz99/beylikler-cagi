// BEYLİKLER ÇAĞI - Han: oyuncuların buluştuğu sohbet yeri.
// Herkes bulunduğu beyliğin hanında yazar. Sohbetteki bir mesaj
// "Kadıya şikâyet et" ile davaya dönüşür; dava kadıya ve divana raporlanır.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Oyuncunun bulunduğu beyliğin hanı
async function yeri(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT p.id, p.username, p.beylik_id,
            COALESCE(p.bulundugu_beylik, p.beylik_id) AS yer_id,
            b.ad AS yer_ad
       FROM players p JOIN beyliks b ON b.id = COALESCE(p.bulundugu_beylik, p.beylik_id)
      WHERE p.id=$1`, [playerId]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return p;
}

// Han durumu: son mesajlar ve kimin yazdığı
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const p = await yeri(c, playerId);
    let mesajlar = [];
    try {
      const r = await c.query(
        `SELECT h.id, h.mesaj, h.at, h.player_id, pl.username,
                COALESCE(pl.beylik_id, 0) AS yazan_beylik
           FROM han_sohbet h JOIN players pl ON pl.id = h.player_id
          WHERE h.beylik_id=$1
          ORDER BY h.at DESC LIMIT 60`, [p.yer_id]);
      mesajlar = r.rows.reverse();
    } catch (e) { if (e.code !== '42P01') throw e; }

    return {
      beylik: p.yer_ad, beylikId: p.yer_id, ben: Number(playerId),
      mesajlar: mesajlar.map(m => ({
        ...m,
        benim: Number(m.player_id) === Number(playerId)
      }))
    };
  } finally { c.release(); }
}

// Mesaj yaz
async function yaz(pool, playerId, metin) {
  metin = String(metin || '').trim().slice(0, 300);
  if (!metin) throw new Error('Boş mesaj gönderilmez');
  return tx(pool, async c => {
    const p = await yeri(c, playerId);
    const { rows: [m] } = await c.query(
      `INSERT INTO han_sohbet (beylik_id, player_id, mesaj) VALUES ($1,$2,$3)
       RETURNING id, at`, [p.yer_id, playerId, metin]);
    return { id: m.id, at: m.at, beylik: p.yer_ad };
  });
}

module.exports = { durum, yaz, yeri };
