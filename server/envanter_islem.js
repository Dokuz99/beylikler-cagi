// BEYLİKLER ÇAĞI - Envanter işlemleri: ye, sat, eve bırak
// Satışta birim fiyat 1-20 akçe arasıdır; elde birden fazla varsa adet seçilir.
const inv = require('./inventory');
const depo = require('./depo');
const { tx, ayar, sayi, duz } = inv;

// Genel varsayilan: urun_fiyat tablosu yoksa bu degerler gecerli
async function varsayilanSinir(c) {
  return {
    min: sayi(duz(await ayar(c, 'satis_min_fiyat', 1))),
    max: sayi(duz(await ayar(c, 'satis_max_fiyat', 20)))
  };
}

// Urun basina fiyat sinirlari: agirlik ve kategoriye gore tanimli.
// itemId verilirse o urunun siniri, verilmezse genel varsayilan doner.
async function satisSinirlari(c, itemId) {
  const yedek = await varsayilanSinir(c);
  if (!itemId) return yedek;
  try {
    const { rows: [f] } = await c.query(
      `SELECT min_fiyat, max_fiyat FROM urun_fiyat WHERE item_id=$1`, [String(itemId)]);
    if (f) return { min: Number(f.min_fiyat), max: Number(f.max_fiyat) };
  } catch (e) { if (e.code !== '42P01') throw e; }
  return yedek;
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

    // Her urune kendi fiyat sinirini ekle: pencere bunu kullanir
    let fiyatlar = {};
    try {
      const r = await c.query(`SELECT item_id, min_fiyat, max_fiyat FROM urun_fiyat`);
      r.rows.forEach(f => { fiyatlar[f.item_id] = f; });
    } catch (e) { if (e.code !== '42P01') throw e; }

    v.urunler = v.urunler.map(u => {
      const f = fiyatlar[u.item_id];
      return {
        ...u,
        yenilebilir: yenilebilir.has(u.item_id),
        cadir_esya: u.item_id === 'cadir_esya',
        min_fiyat: f ? Number(f.min_fiyat) : s.min,
        max_fiyat: f ? Number(f.max_fiyat) : s.max
      };
    });
    v.satisSiniri = s;
    v.cadirKurulu = cadir.length > 0;
    return v;
  } finally { c.release(); }
}

// Sat: envanterden düşer, pazara konur. Fiyat 1-20 arasında olmalı.
// Is ilaniyla verilen araclar odunctur: satilamaz, cadira tasinamaz.
const ODUNC_ARACLAR = ['kazma', 'balta', 'bicak', 'kova', 'olta', 'kayik'];

async function sat(pool, playerId, itemId, fiyat, adet) {
  if (ODUNC_ARACLAR.includes(String(itemId)))
    throw new Error('Bu araç beylikten ödünç verilir; satılamaz.');
  fiyat = Number(fiyat); adet = Number(adet);
  if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    const s = await satisSinirlari(c, itemId);
    if (fiyat < s.min || fiyat > s.max)
      throw new Error(`Bu ürünün fiyatı ${s.min}-${s.max} akçe arasında olmalı`);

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
