// BEYLİKLER ÇAĞI - Çadır kurma ve depo işlemleri
// Çadır kurulunca 5000 birimlik depo açılır; ürünler oraya bırakılır.
const inv = require('./inventory');
const { tx, ayar, sayi, duz } = inv;

// Oyuncu kendi beyliğinin içinde mi?
// Çadır deposu yalnızca oradayken kullanılır: listeler her yerde görünür,
// ama "Eve bırak" ve "Depodan al" yalnızca kendi beyliğinde çalışır.
async function yerindeMi(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT beylik_id, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
       FROM players WHERE id=$1`, [playerId]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return Number(p.beylik_id) === Number(p.yer_id);
}
async function yerKontrol(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT admin FROM players WHERE id=$1`, [playerId]);
  if (p && p.admin) return;   // admin her yerden işlem yapar
  // Zindan: ceza suresi boyunca cadir islemi yapilamaz
  const hukuk = require('./hukuk');
  await hukuk.zindanKontrol(c, playerId);
  if (!(await yerindeMi(c, playerId)))
    throw new Error('Çadırın kendi beyliğinde. Uzaktan çadıra bırakamaz, çadırdan alamazsın — önce kendi beyliğine dön.');
}

async function kapasite(c) {
  return sayi(duz(await ayar(c, 'cadir_depo_kapasite', 5000)));
}

async function agirlik(c, playerId) {
  const { rows } = await c.query(
    `SELECT COALESCE(SUM(d.adet * i.agirlik),0) AS w
       FROM depo d JOIN items i ON i.id = d.item_id
      WHERE d.player_id=$1`, [playerId]);
  return rows.length ? Number(rows[0].w) : 0;
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [cadir] } = await c.query(
      `SELECT ca.*, b.ad AS beylik_ad FROM cadirlar ca
        JOIN beyliks b ON b.id = ca.beylik_id WHERE ca.player_id=$1`, [playerId]);
    const { rows: urunler } = await c.query(
      `SELECT d.item_id, i.ad, i.simge, i.kategori, i.agirlik, d.adet,
              ROUND(d.adet * i.agirlik, 2) AS toplam_agirlik
         FROM depo d JOIN items i ON i.id = d.item_id
        WHERE d.player_id=$1 ORDER BY i.kategori, i.ad`, [playerId]);
    const { rows: [elde] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='cadir_esya'`, [playerId]);
    const kap = await kapasite(c);
    const w = await agirlik(c, playerId);
    return {
      cadir: cadir || null,
      kurulu: !!cadir,
      envanterdeCadir: elde ? Number(elde.qty) : 0,
      urunler, agirlik: w, kapasite: kap,
      doluluk: kap ? Math.round((w / kap) * 100) : 0
    };
  } finally { c.release(); }
}

// Çadır kur: envanterdeki çadır eşyası düşer, depo açılır
async function cadirKur(pool, playerId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT p.id, p.beylik_id, b.ad AS beylik_ad, p.busy_until
         FROM players p JOIN beyliks b ON b.id=p.beylik_id WHERE p.id=$1 FOR UPDATE`,
      [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');

    const { rows: mevcut } = await c.query(
      `SELECT 1 FROM cadirlar WHERE player_id=$1`, [playerId]);
    if (mevcut.length) throw new Error('Çadırın zaten kurulu');

    const { rows: [cadir] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='cadir_esya'`, [playerId]);
    if (!cadir || Number(cadir.qty) < 1)
      throw new Error('Envanterinde çadır yok');

    await inv.dus(c, playerId, 'cadir_esya', 1);
    await c.query(
      `INSERT INTO cadirlar (player_id, beylik_id) VALUES ($1,$2)`, [playerId, p.beylik_id]);
    const kap = await kapasite(c);
    return { kuruldu: true, beylik: p.beylik_ad, kapasite: kap };
  });
}

// Envanterden depoya bırak
// Is ilaniyla verilen araclar odunctur: cadira birakilamaz.
const ODUNC_ARACLAR = ['kazma', 'balta', 'bicak', 'kova', 'olta', 'kayik'];

async function eveBirak(pool, playerId, itemId, adet) {
  if (ODUNC_ARACLAR.includes(String(itemId)))
    throw new Error('Bu araç beylikten ödünç verilir; çadıra bırakılamaz.');
  adet = Number(adet);
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: cadir } = await c.query(
      `SELECT 1 FROM cadirlar WHERE player_id=$1`, [playerId]);
    if (!cadir.length) throw new Error('Önce çadırını kurmalısın');

    const { rows: [it] } = await c.query(`SELECT agirlik FROM items WHERE id=$1`, [itemId]);
    if (!it) throw new Error('Bilinmeyen ürün');

    const kap = await kapasite(c);
    const w = await agirlik(c, playerId);
    if (w + Number(it.agirlik) * adet > kap)
      throw new Error(`Depo dolu (${w.toFixed(0)}/${kap} birim)`);

    await inv.dus(c, playerId, itemId, adet);   // envanterden düş
    await c.query(
      `INSERT INTO depo (player_id, beylik_id, item_id, adet)
       SELECT $1, beylik_id, $2, $3 FROM players WHERE id=$1
       ON CONFLICT (player_id, item_id) DO UPDATE SET adet = depo.adet + EXCLUDED.adet`,
      [playerId, itemId, adet]);
    return { itemId, adet, depo_agirlik: w + Number(it.agirlik) * adet, kapasite: kap };
  });
}

// Depodan envantere al
async function depodanAl(pool, playerId, itemId, adet) {
  adet = Number(adet);
  if (!Number.isInteger(adet) || adet < 1) throw new Error('Geçersiz adet');
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    // Önce kalan miktarı oku; çıkarma sonrası satır sıfıra düşecekse
    // doğrudan sileriz, çünkü miktar kuralı sıfıra izin vermiyor.
    const { rows } = await c.query(
      `SELECT adet FROM depo WHERE player_id=$1 AND item_id=$2 FOR UPDATE`,
      [playerId, itemId]);
    const mevcut = rows.length ? Number(rows[0].adet) : 0;
    if (mevcut < adet) throw new Error('Depoda bu kadar ürün yok');

    if (mevcut === adet) {
      await c.query(`DELETE FROM depo WHERE player_id=$1 AND item_id=$2`, [playerId, itemId]);
    } else {
      await c.query(
        `UPDATE depo SET adet = adet - $3 WHERE player_id=$1 AND item_id=$2`,
        [playerId, itemId, adet]);
    }
    await inv.ekle(c, playerId, itemId, adet);
    return { itemId, adet, kalan: mevcut - adet };
  });
}

module.exports = { durum, cadirKur, eveBirak, depodanAl, kapasite, yerKontrol };
