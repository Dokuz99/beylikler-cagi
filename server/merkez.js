// BEYLİKLER ÇAĞI - Beylik Merkezi: tarla, ağıl ve hayvan fiyatları
// Fiyatları beylik belirler. Şimdilik beyliğe kayıtlı her oyuncu
// değiştirebilir; divan sistemi gelince bu yetki daraltılacak.
const inv = require('./inventory');
const { tx, ayar, sayi, duz } = inv;

const KURALLAR = {
  tarla_fiyat: { min: 1, max: 5000, ad: 'Tarla fiyatı' },
  agil_fiyat:  { min: 1, max: 5000, ad: 'Ağıl fiyatı' },
  tavuk:       { min: 1, max: 2000, ad: 'Tavuk fiyatı' },
  koyun:       { min: 1, max: 2000, ad: 'Koyun fiyatı' },
  inek:        { min: 1, max: 5000, ad: 'İnek fiyatı' },
  dana:        { min: 1, max: 5000, ad: 'Dana fiyatı' }
};

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [b] } = await c.query(
      `SELECT b.id, b.ad, b.hazine, b.tarla_fiyat, b.agil_fiyat, b.fiyatlar
         FROM players p JOIN beyliks b ON b.id = p.beylik_id WHERE p.id=$1`, [playerId]);
    const f = b.fiyatlar || {};

    const { rows: tarlaSayi } = await c.query(
      `SELECT COUNT(*) AS n FROM tarlalar WHERE player_id=$1`, [playerId]);
    const { rows: agilSayi } = await c.query(
      `SELECT COUNT(*) AS n FROM agillar WHERE player_id=$1`, [playerId]);

    const limit = {
      tarla: sayi(duz(await ayar(c, 'tarla_limit', 2))),
      agil: sayi(duz(await ayar(c, 'agil_limit', 1)))
    };

    // Beylik deposundaki ürünler (merkezde görünür)
    const beylikEnvanter = await inv.beylikListele(c, b.id);

    // Tahtta oturan kişi mi? (taht tablosu yoksa false)
    let yetkili = false;
    try {
      const { rows: [t] } = await c.query(
        `SELECT player_id FROM taht WHERE beylik_id=$1`, [b.id]);
      yetkili = !!t && Number(t.player_id) === Number(playerId);
    } catch (e) {
      if (e.code !== '42P01') throw e;
    }

    return {
      yetkili,
      beylik: { id: b.id, ad: b.ad, hazine: Number(b.hazine) },
      fiyatlar: {
        tarla_fiyat: Number(b.tarla_fiyat),
        agil_fiyat: Number(b.agil_fiyat),
        tavuk: Number(f.tavuk || 30),
        koyun: Number(f.koyun || 120),
        inek: Number(f.inek || 300),
        dana: Number(f.dana || 250)
      },
      benim: { tarla: Number(tarlaSayi[0].n), agil: Number(agilSayi[0].n) },
      limit,
      beylikEnvanter,
      kurallar: KURALLAR
    };
  } finally { c.release(); }
}

// Fiyat değiştir: tarla, ağıl ya da hayvan
async function fiyatAyarla(pool, playerId, alan, deger) {
  const kural = KURALLAR[alan];
  if (!kural) throw new Error('Geçersiz fiyat alanı');
  const v = Number(deger);
  if (!Number.isInteger(v) || v < kural.min || v > kural.max)
    throw new Error(`${kural.ad} ${kural.min}-${kural.max} arasında olmalı`);

  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    if (alan === 'tarla_fiyat' || alan === 'agil_fiyat') {
      await c.query(`UPDATE beyliks SET ${alan} = $1 WHERE id=$2`, [v, p.beylik_id]);
    } else {
      await c.query(
        `UPDATE beyliks SET fiyatlar = jsonb_set(fiyatlar, ARRAY[$1], to_jsonb($2::int))
          WHERE id=$3`, [alan, v, p.beylik_id]);
    }
    return { alan, deger: v };
  });
}

module.exports = { durum, fiyatAyarla, KURALLAR };
