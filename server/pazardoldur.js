// BEYLİKLER ÇAĞI - Beylik aletleri: kazma ve balta
// Pazar boş kalır; aletler yalnızca beylik envanterine konur ve
// beylik adına açılan iş ilanlarıyla ödünç verilir.
const inv = require('./inventory');
const { tx } = inv;

// Beylik envanterine konulacak aletler
const ALETLER = [
  ['kazma', 'Kazma',       '⛏️', 'alet', 2],
  ['balta', 'Demir Balta', '🪓', 'alet', 2]
];

const ADET = 20;   // her beyliğe kaç adet

async function doldur(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    // Ürünler katalogda yoksa ekle
    for (const [id, ad, simge, kategori, agirlik] of ALETLER) {
      await c.query(
        `INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO NOTHING`, [id, ad, simge, kategori, agirlik]);
    }

    // Her beyliğin envanterine aletleri ekle (yoksa)
    let eklenen = 0;
    const { rows: beylikler } = await c.query(`SELECT id FROM beyliks ORDER BY id`);
    for (const b of beylikler) {
      for (const [id] of ALETLER) {
        const { rowCount } = await c.query(
          `INSERT INTO beylik_envanter (beylik_id, item_id, qty)
           SELECT $1, $2, $3
            WHERE NOT EXISTS (
              SELECT 1 FROM beylik_envanter be
               WHERE be.beylik_id=$1 AND be.item_id=$2)`,
          [b.id, id, ADET]);
        eklenen += rowCount;
      }
    }
    return { eklenen, adet: ADET, urunler: ALETLER.map(a => a[0]) };
  });
}

module.exports = { doldur, ALETLER };
