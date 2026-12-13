// BEYLİKLER ÇAĞI - Pazarı doldur: ekmek, balta, kazma, olta
// Bu iş kayıt anına bağlı değildir; oyundaki düğmeden çağrılır.
const inv = require('./inventory');
const { tx } = inv;

const URUNLER = [
  ['ekmek', 'Ekmek',       '🍞', 'yiyecek', 1],
  ['balta', 'Demir Balta', '🪓', 'alet',    2],
  ['kazma', 'Kazma',       '⛏️', 'alet',    2],
  ['olta',  'Olta',        '🎣', 'alet',    1]
];

const FIYAT = 10;
const ADET = 1;

async function doldur(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    // Ürünler katalogda yoksa ekle
    for (const [id, ad, simge, kategori, agirlik] of URUNLER) {
      await c.query(
        `INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO NOTHING`, [id, ad, simge, kategori, agirlik]);
    }

    // Her beyliğin pazarına ekle (eksik olanları)
    let eklenen = 0;
    const { rows: beylikler } = await c.query(`SELECT id FROM beyliks ORDER BY id`);
    for (const b of beylikler) {
      for (const [id] of URUNLER) {
        const { rowCount } = await c.query(
          `INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
           SELECT $1, 'beylik', $2, $3, $4
            WHERE NOT EXISTS (
              SELECT 1 FROM pazar pz
               WHERE pz.beylik_id=$1 AND pz.satici='beylik' AND pz.item_id=$2)`,
          [b.id, id, FIYAT, ADET]);
        eklenen += rowCount;
      }
    }
    return { eklenen, beylik: p.beylik_id, fiyat: FIYAT, adet: ADET };
  });
}

module.exports = { doldur, URUNLER };
