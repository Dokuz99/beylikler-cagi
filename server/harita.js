// BEYLİKLER ÇAĞI - Harita: üç beylik ve konumları
const inv = require('./inventory');
const { ayar, duz, sayi } = inv;

async function harita(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: beylikler } = await c.query(
      `SELECT id, ad, aciklama, kiyi, orman, sayginlik, hazine, renk, konum_x, konum_y
         FROM beyliks ORDER BY id`);
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, bulundugu_beylik, seyahat_bitis, seyahat_hedef
         FROM players WHERE id=$1`, [playerId]);
    const yolda = p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date();
    const { rows: [hedef] } = p.seyahat_hedef
      ? await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [p.seyahat_hedef])
      : { rows: [] };

    for (const b of beylikler) {
      const { rows: k } = await c.query(
        `SELECT tip, urun_id, verim FROM kaynaklar WHERE beylik_id=$1 ORDER BY tip, urun_id`, [b.id]);
      const { rows: o } = await c.query(
        `SELECT COUNT(*) AS n FROM players WHERE bulundugu_beylik=$1`, [b.id]);
      b.kaynaklar = k;
      b.icindeki_oyuncu = Number(o[0].n);
      b.benim_beyligim = b.id === p.beylik_id;
      b.bulundugum = b.id === p.bulundugu_beylik;
    }
    return {
      beylikler,
      benim: { beylik_id: p.beylik_id, bulundugu: p.bulundugu_beylik },
      yolda: yolda ? { hedef: hedef ? hedef.ad : null, bitis: p.seyahat_bitis } : null,
      seyahat_sure: sayi(duz(await ayar(c, 'seyahat_sure_saat', 1))),
      han_ucreti: sayi(duz(await ayar(c, 'han_ucret', 2)))
    };
  } finally { c.release(); }
}

module.exports = { harita };
