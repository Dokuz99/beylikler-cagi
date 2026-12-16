// BEYLİKLER ÇAĞI - Karakter: karın, yemek, özellikler
// Karın 3 birimde doyar. Her yemeğin kendi etkisi vardır.
// Gün sonunda karın dolmamışsa rastgele iki özellikten 2 puan düşer.
const inv = require('./inventory');
const { tx, ayar, sayi, duz } = inv;

async function ayarlar(c) {
  return {
    karinLimiti: sayi(duz(await ayar(c, 'karin_limiti', 3))),
    aclikCeza: sayi(duz(await ayar(c, 'aclik_ceza', 2))),
    kacOzellik: sayi(duz(await ayar(c, 'aclik_kac_ozellik', 2))),
    ustSinir: sayi(duz(await ayar(c, 'ozellik_ust_sinir', 250)))
  };
}

// Karakter ekranı: özellikler, karın durumu ve yiyebileceği yemekler
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT p.id, p.username, p.guc, p.zeka, p.karizma,
              COALESCE(p.giysi_karizma, 0) AS giysi_karizma, p.karin, p.akce,
              p.cinsiyet,
              p.aclik_gunu, p.busy_reason, p.busy_until,
              kb.ad AS beylik, kb.hazine, sb.ad AS bulundugu
         FROM players p
         JOIN beyliks kb ON kb.id = p.beylik_id
         LEFT JOIN beyliks sb ON sb.id = COALESCE(p.bulundugu_beylik, p.beylik_id)
        WHERE p.id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const a = await ayarlar(c);

    // Yemekler: yalnızca elinde olanlar (etki sütunları arayüzde gösterilmez)
    const { rows: yemekler } = await c.query(
      `SELECT i.id, i.ad, i.simge, inv.qty AS elde
         FROM yemek_etkileri y
         JOIN items i ON i.id = y.item_id
         JOIN inventory inv ON inv.item_id = i.id AND inv.player_id = $1
        WHERE inv.qty > 0
        ORDER BY i.ad`, [playerId]);

    // Üzerinde taşıdığı ürünler (depodakiler burada görünmez)
    const { rows: urunler } = await c.query(
      `SELECT i.item_id, it.ad, it.simge, it.kategori, it.agirlik, i.qty,
              ROUND(i.qty * it.agirlik, 2) AS toplam_agirlik
         FROM inventory i JOIN items it ON it.id = i.item_id
        WHERE i.player_id=$1
        ORDER BY it.kategori, it.ad`, [playerId]);
    const yemekIdler = new Set(yemekler.map(y => y.id));

    // Savaş eşyaları listesi: sopa gibi 'parca' kategorisindeki aletler
    // de giyilebilsin diye kategoriye ek olarak bu liste de kontrol edilir.
    const { rows: savasRows } = await c.query(
      `SELECT item_id FROM savas_silahlari`)
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });
    const savasAletleri = new Set(savasRows.map(r => r.item_id));

    const { rows: [agirlik] } = await c.query(
      `SELECT COALESCE(SUM(i.qty * it.agirlik),0)::float8 AS w
         FROM inventory i JOIN items it ON it.id = i.item_id
        WHERE i.player_id=$1`, [playerId]);
    // Yonetici icin envanter siniri yok (0 = sinirsiz gosterimi)
    const { rows: [yn] } = await c.query(
      `SELECT admin FROM players WHERE id=$1`, [playerId]);
    const envanterLimit = (yn && yn.admin)
      ? 0
      : sayi(duz(await ayar(c, 'envanter_limit', 50)));
    const { rows: cadir } = await c.query(
      `SELECT 1 FROM cadirlar WHERE player_id=$1`, [playerId]);

    return {
      karakter: {
        username: p.username, beylik: p.beylik, bulundugu: p.bulundugu,
        guc: p.guc, zeka: p.zeka,
        // Görünen karizma: taban + giyilen eşyaların toplamı.
        // karizma artık TOPLAMI taşır; ayrı "+N" yazısı çıkmaz.
        karizma: Number(p.karizma) + Number(p.giysi_karizma || 0),
        karizmaTaban: Number(p.karizma),
        giysiKarizma: Number(p.giysi_karizma || 0),
        karin: p.karin, karinLimiti: a.karinLimiti,
        doydu: p.karin >= a.karinLimiti,
        aclikGunu: p.aclik_gunu, akce: p.akce, hazine: p.hazine,
        mesgul: p.busy_until && new Date(p.busy_until) > new Date() ? p.busy_reason : null
      },
      yemekler,
      envanter: {
        // Giyilebilir eşyalar: envanter listesinde "Giy" düğmesi çıkar.
        // Kategori giysi/taki/savas olanlar + savaş listesindeki aletler.
        // Sopa 'parca' kategorisinde olduğu için kategoriye ek olarak
        // savas_silahlari listesine de bakılır.
        giyilebilir: urunler
          .filter(u => ['giysi', 'taki', 'savas'].includes(String(u.kategori))
            || savasAletleri.has(u.item_id))
          .map(u => u.item_id),
        urunler: urunler.map(u => ({
          ...u,
          yenilebilir: yemekIdler.has(u.item_id),
          cadir_esya: u.item_id === 'cadir_esya'
        })),
        agirlik, limit: envanterLimit
      },
      cadirKurulu: cadir.length > 0,
      kurallar: a
    };
  } finally { c.release(); }
}

// Yemek ye: karın dolar, özellikler artar
async function ye(pool, playerId, itemId) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT * FROM players WHERE id=$1 FOR UPDATE`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const a = await ayarlar(c);

    if (p.karin >= a.karinLimiti)
      throw new Error(`Karnın zaten doydu (${p.karin}/${a.karinLimiti})`);

    // Kesimden çıkan çiğ et ve but porsiyonlanmadan yenmez
    const CIG = { et: 'Çiğ et', but: 'Tavuk butu' };
    if (CIG[String(itemId)]) {
      const tur = String(itemId) === 'et' ? 'et_porsiyon' : 'tavuk_porsiyon';
      throw new Error(`${CIG[String(itemId)]} çiğdir; kasapta ${tur === 'et_porsiyon'
        ? 'Et Porsiyon' : 'Tavuk Porsiyon'} yaptırıp öyle yemelisin`);
    }

    const { rows: [y] } = await c.query(
      `SELECT y.*, i.ad FROM yemek_etkileri y JOIN items i ON i.id = y.item_id
        WHERE y.item_id=$1`, [String(itemId || '')]);
    if (!y) throw new Error('Bu yenilebilir bir ürün değil');

    // Envanterde var mı
    const { rows: [elde] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2`, [playerId, y.item_id]);
    if (!elde || Number(elde.qty) < 1) throw new Error(`${y.ad} envanterinde yok`);
    await inv.dus(c, playerId, y.item_id, 1);

    const yeniKarin = Math.min(a.karinLimiti, Number(p.karin) + Number(y.karin));
    const guc = Math.min(a.ustSinir, Number(p.guc) + Number(y.guc));
    const zeka = Math.min(a.ustSinir, Number(p.zeka) + Number(y.zeka));
    const karizma = Math.min(a.ustSinir, Number(p.karizma) + Number(y.karizma));

    await c.query(
      `UPDATE players SET karin=$2, guc=$3, zeka=$4, karizma=$5 WHERE id=$1`,
      [playerId, yeniKarin, guc, zeka, karizma]);

    return {
      yedi: y.ad, karin: yeniKarin, limit: a.karinLimiti,
      doydu: yeniKarin >= a.karinLimiti,
      kazanc: { guc: Number(y.guc), zeka: Number(y.zeka), karizma: Number(y.karizma) },
      yeni: { guc, zeka, karizma }
    };
  });
}

// Gün sonu: karın sıfırlanır; doymamışsa rastgele iki özellikten ceza düşer
async function gunSonu(pool) {
  const c = await pool.connect();
  try {
    const a = await ayarlar(c);
    const { rows: oyuncular } = await c.query(
      `SELECT id, guc, zeka, karizma, karin FROM players`);
    const rapor = [];
    for (const p of oyuncular) {
      if (Number(p.karin) >= a.karinLimiti) {
        await c.query(`UPDATE players SET karin=0, aclik_gunu=0 WHERE id=$1`, [p.id]);
        rapor.push({ oyuncu: p.id, ceza: 0 });
        continue;
      }
      // Rastgele iki özellik seç
      const ozellikler = ['guc', 'zeka', 'karizma'].sort(() => Math.random() - 0.5)
        .slice(0, Math.max(1, a.kacOzellik));
      const set = ozellikler.map(o => `${o} = GREATEST(0, ${o} - $2)`).join(', ');
      await c.query(
        `UPDATE players SET ${set}, karin=0, aclik_gunu = aclik_gunu + 1 WHERE id=$1`,
        [p.id, a.aclikCeza]);
      rapor.push({ oyuncu: p.id, ceza: a.aclikCeza, ozellikler });
    }
    return { gunSonu: true, oyuncu: rapor.length, rapor };
  } finally { c.release(); }
}

module.exports = { durum, ye, gunSonu, ayarlar };
