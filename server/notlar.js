// BEYLİKLER ÇAĞI - Gün sonu notları: yapılamayan işlerin nedenleri buraya yazılır
const inv = require('./inventory');
const { tx, ayar, duz } = inv;

// Not ekle (tek satırlık kayıt)
async function not(c, playerId, konu, mesaj) {
  const acik = duz(await ayar(c, 'malzeme_not_yaz', 'true')) === 'true';
  if (!acik) return;
  await c.query(
    `INSERT INTO gun_notlari (player_id, konu, mesaj) VALUES ($1,$2,$3)`,
    [playerId, konu, mesaj]);
}

// Oyuncunun bugünkü notları
async function listele(c, playerId, gunSayisi = 3) {
  const { rows } = await c.query(
    `SELECT id, gun, konu, mesaj, at FROM gun_notlari
      WHERE player_id=$1 AND gun >= CURRENT_DATE - ($2 || ' days')::interval
      ORDER BY at DESC LIMIT 30`, [playerId, gunSayisi]);
  return rows;
}

// Malzeme kontrolü: çadırda (depo) ve envanterde aranır
async function malzemeVarMi(c, playerId, itemId, adet = 1) {
  const { rows: [r] } = await c.query(
    `SELECT
       COALESCE((SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2), 0)
     + COALESCE((SELECT adet FROM depo WHERE player_id=$1 AND item_id=$2), 0) AS toplam`,
    [playerId, itemId]);
  return Number(r ? r.toplam : 0) >= adet;
}

// Malzeme adları (not metinlerinde kullanılır)
const MALZEME_AD = {
  bugday: 'buğday', misir: 'mısır', bicak: 'bıçak', kova: 'kova',
  balta: 'balta', kazma: 'kazma', olta: 'olta'
};

module.exports = { not, listele, malzemeVarMi, MALZEME_AD };
