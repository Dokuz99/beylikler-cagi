// BEYLİKLER ÇAĞI - Giyilebilir eşya: giy, çıkar, karakter görünümü
// Terzi ve sarrafın ürettiği giysi/takılar yenmez; giyilir ve karizma verir.
// Oyuncunun cinsiyeti karakter figüründe görünür.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Giyilebilir eşyalar ve karizma etkileri
// Giyilebilir eşyalar ve karizma etkileri.
// Savaş eşyaları (kılıç, mızrak, zırh, kalkan) da giyilir; onların
// saldırı/savunma değerleri savas_silahlari tablosunda tutulur.
const GIYSI = {
  eldiven: 1, kemer: 1, corap: 1, sapka: 1, gomlek: 1, salvar: 1,
  pantalon: 2, ayakkabi: 1, bot: 2, kaftan: 3,
  yuzuk: 2, kolye: 4, kupe: 6, taki_kemer: 10
};
// Savaş aletleri ayri tutulur: onlar giyilir ama karizma vermez,
// saldiri/savunma degerleri savas_silahlari tablosundan okunur.
const SILAH = { kilic: 'silah', mizrak: 'silah', zirh: 'zirh', kalkan: 'kalkan' };
const GİYİLECEK = [...Object.keys(GIYSI), ...Object.keys(SILAH)];

// Özellik üst sınırı: bu değere ulaşan oyuncuda giysi etkisi üzerine eklenir
const UST_SINIR = 250;
const SLOT = {
  sapka: 'baş', gomlek: 'gövde', kaftan: 'gövde', pantalon: 'bacak',
  salvar: 'bacak', ayakkabi: 'ayak', bot: 'ayak', corap: 'ayak',
  eldiven: 'el', kemer: 'bel', taki_kemer: 'bel',
  yuzuk: 'takı', kolye: 'takı', kupe: 'takı',
  // Savaş yerleri: sağ elde saldırı silahı, solda kalkan, gövdede zırh
  ...SILAH
};

// Karakter ekranı: cinsiyet, giyilenler, karizma toplamı
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT p.id, p.username, p.guc, p.zeka, p.karizma, p.cinsiyet
         FROM players p WHERE p.id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const { rows: giyilen } = await c.query(
      `SELECT g.item_id, i.ad, i.simge, COALESCE(ge.karizma, 0) AS karizma,
              COALESCE(ge.cinsiyet, 'her') AS cinsiyet
         FROM giyilenler g
         JOIN items i ON i.id = g.item_id
         LEFT JOIN giysi_etkileri ge ON ge.item_id = g.item_id
        WHERE g.player_id=$1 ORDER BY i.ad`, [playerId])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    // Envanterde giyilebilecek ama giyilmemiş eşyalar
    const { rows: envanter } = await c.query(
      `SELECT inv.item_id, i.ad, i.simge, inv.qty,
              COALESCE(ge.karizma, 0) AS karizma, COALESCE(ge.cinsiyet,'her') AS cinsiyet
         FROM inventory inv JOIN items i ON i.id = inv.item_id
         LEFT JOIN giysi_etkileri ge ON ge.item_id = i.id
        WHERE inv.player_id=$1 AND inv.qty > 0
          AND inv.item_id = ANY($2::text[]) ORDER BY i.ad`,
      [playerId, GİYİLECEK]).catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    const giyilenKarizma = giyilen.reduce((t, g) => t + Number(g.karizma || 0), 0);
    return {
      cinsiyet: p.cinsiyet || 'erkek',
      giyilen,
      cikarilabilir: envanter,
      giyilenKarizma,
      karizmaToplam: Number(p.karizma),
      slotlar: SLOT
    };
  } finally { c.release(); }
}

// Cinsiyet seç: kadın ya da erkek
async function cinsiyetSec(pool, playerId, cinsiyet) {
  cinsiyet = String(cinsiyet || '');
  if (!['erkek', 'kadin'].includes(cinsiyet))
    throw new Error('Cinsiyet kadın ya da erkek olmalı');
  return tx(pool, async c => {
    await c.query(`UPDATE players SET cinsiyet=$2 WHERE id=$1`, [playerId, cinsiyet]);
    return { cinsiyet };
  });
}

// Giy: envanterden düşmez, "giyilenler" listesine eklenir
async function giy(pool, playerId, itemId) {
  itemId = String(itemId || '');
  if (!GİYİLECEK.includes(itemId)) throw new Error('Bu eşya giyilemez');
  return tx(pool, async c => {
    const { rows: [el] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2`, [playerId, itemId]);
    if (!el || Number(el.qty) < 1) throw new Error('Bu eşya envanterinde yok');

    const { rows: [mevcut] } = await c.query(
      `SELECT 1 FROM giyilenler WHERE player_id=$1 AND item_id=$2`, [playerId, itemId]);
    if (mevcut) throw new Error('Bu eşyayı zaten giyiyorsun');

    // Aynı slottaki eşyalar çıkarılır (başa iki şapka olmaz)
    const slot = SLOT[itemId];
    const { rows: ayniSlot } = await c.query(
      `SELECT item_id FROM giyilenler WHERE player_id=$1`, [playerId]);
    for (const g of ayniSlot) {
      if (SLOT[g.item_id] === slot) await c.query(
        `DELETE FROM giyilenler WHERE player_id=$1 AND item_id=$2`, [playerId, g.item_id]);
    }

    // Eşya envanterden düşer: üzerine giyilir, stokta kalmaz
    await inv.dus(c, playerId, itemId, 1);
    await c.query(
      `INSERT INTO giyilenler (player_id, item_id) VALUES ($1,$2)
       ON CONFLICT DO NOTHING`, [playerId, itemId]);

    // Karizma etkisi: özellik 250'ye (üst sınır) ulaşmışsa giysi etkisi
    // üst sınırın üzerine eklenir; aksi halde normal eklenir ve 250'de durur.
    const kazanc = GIYSI[itemId] || 0;
    if (kazanc) await c.query(
      `UPDATE players
          SET giysi_karizma = LEAST(1000, COALESCE(giysi_karizma,0) + $2),
              karizma = CASE WHEN karizma >= $3
                             THEN karizma
                             ELSE LEAST($3, karizma + $2) END
        WHERE id=$1`, [playerId, kazanc, UST_SINIR]);

    const { rows: [it] } = await c.query(`SELECT ad, simge FROM items WHERE id=$1`, [itemId]);
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Eşya giyildi',
      mesaj: `${it ? it.simge + ' ' + it.ad : itemId} giyildi (+${kazanc} karizma)` });
    return { itemId, slot, karizma: kazanc };
  });
}

// Çıkar: giyilenler listesinden silinir, karizma geri alınır
async function cikar(pool, playerId, itemId) {
  itemId = String(itemId || '');
  return tx(pool, async c => {
    const { rows: [g] } = await c.query(
      `SELECT 1 FROM giyilenler WHERE player_id=$1 AND item_id=$2`, [playerId, itemId]);
    if (!g) throw new Error('Bu eşyayı giymiyorsun');
    await c.query(`DELETE FROM giyilenler WHERE player_id=$1 AND item_id=$2`,
      [playerId, itemId]);
    // Çıkarılan eşya envantere geri döner
    await inv.ekle(c, playerId, itemId, 1);
    const kayip = GIYSI[itemId] || 0;
    if (kayip) await c.query(
      `UPDATE players
          SET giysi_karizma = GREATEST(0, COALESCE(giysi_karizma,0) - $2),
              karizma = CASE WHEN giysi_karizma > 0 AND karizma >= $3
                             THEN karizma
                             ELSE GREATEST(0, karizma - $2) END
        WHERE id=$1`, [playerId, kayip, UST_SINIR]);
    return { itemId, karizma: -kayip };
  });
}

module.exports = { durum, giy, cikar, cinsiyetSec, GIYSI, GİYİLECEK, SLOT };
