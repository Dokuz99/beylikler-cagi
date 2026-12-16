// BEYLİKLER ÇAĞI - Envanter işlemleri: ye, sat, eve bırak
// Satışta birim fiyat 1-20 akçe arasıdır; elde birden fazla varsa adet seçilir.
const inv = require('./inventory');
const depo = require('./depo');
const { tx, ayar, sayi, duz } = inv;

async function satisSinirlari(c) {
  return {
    min: sayi(duz(await ayar(c, 'satis_min_fiyat', 1))),
    max: sayi(duz(await ayar(c, 'satis_max_fiyat', 20)))
  };
}

// Envanter ekranı: yalnızca ELİNDE OLAN ürünler + her ürünün yapabilecekleri
async function liste(pool, playerId) {
  const c = await pool.connect();
  try {
    const v = await inv.listele(c, playerId);
    const { rows: yemekler } = await c.query(
      `SELECT item_id FROM yemek_etkileri`);
    const yenilebilir = new Set(yemekler.map(y => y.item_id));
    const s = await satisSinirlari(c);
    const { rows: cadir } = await c.query(
      `SELECT 1 FROM cadirlar WHERE player_id=$1`, [playerId]);

    v.urunler = v.urunler.map(u => ({
      ...u,
      yenilebilir: yenilebilir.has(u.item_id),
      cadir_esya: u.item_id === 'cadir_esya'
    }));
    v.satisSiniri = s;
    v.cadirKurulu = cadir.length > 0;
    return v;
  } finally { c.release(); }
}

// Sat: envanterden düşer, pazara konur. Fiyat 1-20 arasında olmalı.
async function sat(pool, playerId, itemId, fiyat, adet) {
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    const s = await satisSinirlari(c);
    if (fiyat < s.min || fiyat > s.max)
      throw new Error(`Fiyat ${s.min}-${s.max} akçe arasında olmalı`);

    // İlan, OYUNCUNUN BULUNDUĞU beyliğe düşer: pazar orayı gösterir.
    const { rows: [p] } = await c.query(
      `SELECT COALESCE(bulundugu_beylik, beylik_id) AS yer_id
         FROM players WHERE id=$1`, [playerId]);
    const { rows: [elde] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2`, [playerId, itemId]);
    if (!elde || Number(elde.qty) < adet)
      throw new Error(`Elinde ${elde ? elde.qty : 0} adet var, ${adet} satamazsın`);

    await inv.dus(c, playerId, itemId, adet);
    const { rows: [r] } = await c.query(
      `INSERT INTO pazar (beylik_id, satici, player_id, item_id, fiyat, adet)
       VALUES ($1,'oyuncu',$2,$3,$4,$5) RETURNING id`,
      [p.yer_id, playerId, itemId, fiyat, adet]);
    return { ilanId: r.id, itemId, adet, fiyat };
  });
}

module.exports = { liste, sat, satisSinirlari, cadirKur: depo.cadirKur,
  eveBirak: depo.eveBirak, depoDurum: depo.durum, depodanAl: depo.depodanAl };
