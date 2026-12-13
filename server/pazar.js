// BEYLİKLER ÇAĞI - Pazar: beyliğin ve oyuncuların sattığı ürünler
const inv = require('./inventory');
const { tx } = inv;

// Aynı ürün + aynı fiyat tek satırda; ucuzdan pahalıya
async function liste(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(`SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    const { rows } = await c.query(
      `SELECT pz.item_id, i.ad, i.simge, pz.fiyat,
              SUM(pz.adet) AS toplam, COUNT(*) AS satici_sayisi
         FROM pazar pz JOIN items i ON i.id = pz.item_id
        WHERE pz.beylik_id=$1 AND pz.adet > 0
        GROUP BY pz.item_id, i.ad, i.simge, pz.fiyat
        ORDER BY i.ad, pz.fiyat`, [p.beylik_id]);
    const benim = await c.query(
      `SELECT pz.id, pz.item_id, i.ad, i.simge, pz.fiyat, pz.adet
         FROM pazar pz JOIN items i ON i.id = pz.item_id
        WHERE pz.player_id=$1 AND pz.adet > 0 ORDER BY pz.created_at DESC`, [playerId]);
    return { satirlar: rows, ilanlarim: benim.rows };
  } finally { c.release(); }
}

// Beylik adına satışa koyma (beylik envanterinden düşer)
async function beylikSat(pool, playerId, itemId, fiyat, adet) {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(`SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    await inv.beylikDus(c, p.beylik_id, itemId, adet);
    const { rows: [r] } = await c.query(
      `INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
       VALUES ($1,'beylik',$2,$3,$4) RETURNING id`, [p.beylik_id, itemId, fiyat, adet]);
    return { ilanId: r.id };
  });
}

// Oyuncu kendi ürününü satışa koyar
async function oyuncuSat(pool, playerId, itemId, fiyat, adet) {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(`SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    await inv.dus(c, playerId, itemId, adet);
    const { rows: [r] } = await c.query(
      `INSERT INTO pazar (beylik_id, satici, player_id, item_id, fiyat, adet)
       VALUES ($1,'oyuncu',$2,$3,$4,$5) RETURNING id`,
      [p.beylik_id, playerId, itemId, fiyat, adet]);
    return { ilanId: r.id };
  });
}

// Satın al: aynı fiyat satırındaki satıcılardan rastgele düşülür
async function al(pool, playerId, itemId, fiyat, adet) {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT akce, beylik_id FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    const tutar = fiyat * adet;
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [tutar, playerId]);
    if (!rowCount) throw new Error('Yeterli akçen yok');

    const { rows } = await c.query(
      `SELECT id, satici, player_id, adet FROM pazar
        WHERE beylik_id=$1 AND item_id=$2 AND fiyat=$3 AND adet > 0
          AND NOT (satici='oyuncu' AND player_id=$4)
        ORDER BY random() FOR UPDATE`, [p.beylik_id, itemId, fiyat, playerId]);

    const toplam = rows.reduce((s, r) => s + Number(r.adet), 0);
    if (toplam < adet) throw new Error(toplam ? `Bu fiyattan sadece ${toplam} adet var` : 'Stok kalmadı');

    let kalan = adet;
    for (const r of rows) {
      if (!kalan) break;
      const alinan = Math.min(kalan, Number(r.adet));
      await c.query(`UPDATE pazar SET adet = adet - $1 WHERE id=$2`, [alinan, r.id]);
      if (r.satici === 'beylik')
        await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`,
          [alinan * fiyat, p.beylik_id]);
      else
        await c.query(`UPDATE players SET akce = akce + $1 WHERE id=$2`,
          [alinan * fiyat, r.player_id]);
      kalan -= alinan;
    }
    await inv.ekle(c, playerId, itemId, adet);
    return { itemId, adet, tutar };
  });
}

// İlanı geri çek
async function geriCek(pool, playerId, ilanId) {
  return tx(pool, async c => {
    const { rows: [r] } = await c.query(
      `SELECT * FROM pazar WHERE id=$1 FOR UPDATE`, [ilanId]);
    if (!r || Number(r.adet) === 0) throw new Error('İlan bulunamadı');
    if (r.satici === 'beylik') {
      await inv.beylikEkle(c, r.beylik_id, r.item_id, Number(r.adet));
    } else {
      if (r.player_id !== playerId) throw new Error('Bu ilan senin değil');
      await inv.ekle(c, playerId, r.item_id, Number(r.adet));
    }
    await c.query(`UPDATE pazar SET adet = 0 WHERE id=$1`, [ilanId]);
    return { iade: Number(r.adet) };
  });
}

module.exports = { liste, beylikSat, oyuncuSat, al, geriCek };
