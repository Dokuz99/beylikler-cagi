// BEYLİKLER ÇAĞI - Arkadaş listesi: ekle, çıkar, listele.
// Arkadaşlık tek taraflıdır: sen eklediğinde senin listende görünür.
const inv = require('./inventory');
const { tx } = inv;

async function listele(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows } = await c.query(
      `SELECT a.hedef_id AS id, pl.username, pl.beylik_id
         FROM arkadaslar a JOIN players pl ON pl.id = a.hedef_id
        WHERE a.player_id=$1 ORDER BY pl.username`, [playerId])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });
    return { arkadaslar: rows };
  } finally { c.release(); }
}

async function ekle(pool, playerId, hedefId) {
  hedefId = Number(hedefId);
  if (!hedefId) throw new Error('Eklenecek oyuncu seçilmedi');
  if (hedefId === Number(playerId)) throw new Error('Kendini arkadaş ekleyemezsin');
  return tx(pool, async c => {
    const { rows: [h] } = await c.query(
      `SELECT username FROM players WHERE id=$1`, [hedefId]);
    if (!h) throw new Error('Oyuncu bulunamadı');
    await c.query(
      `INSERT INTO arkadaslar (player_id, hedef_id) VALUES ($1,$2)
       ON CONFLICT DO NOTHING`, [playerId, hedefId])
      .catch(e => { if (e.code !== '42P01') throw e; });
    return { eklenen: h.username };
  });
}

async function cikar(pool, playerId, hedefId) {
  return tx(pool, async c => {
    await c.query(`DELETE FROM arkadaslar WHERE player_id=$1 AND hedef_id=$2`,
      [playerId, Number(hedefId)])
      .catch(e => { if (e.code !== '42P01') throw e; });
    return { cikarildi: true };
  });
}

module.exports = { listele, ekle, cikar };
