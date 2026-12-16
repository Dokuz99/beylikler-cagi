// BEYLİKLER ÇAĞI - Seyahat: başka beyliğe gitme, konaklama, dönüş
// Kurallar: seyahat 1 saat sürer, meşgulken çıkılmaz, yolda iş yapılmaz.
// Kendi konutunun bulunduğu beyliğe gidişte han ücreti alınmaz; başkasında alınır.
const inv = require('./inventory');

async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}
// Yolculuk süresi: admin 3 saniye, normal oyuncu 1 iş günü.
// İş günü ayarı game_config'teki is_gunu_saat değeridir (1 iş günü = 1 saat).
async function isGunuMs(c) {
  const saat = sayi(duz(await ayar(c, 'is_gunu_saat', 1)));
  return Math.max(1, saat) * 60 * 60 * 1000;
}
async function sureHesapla(c, playerId, saat) {
  if (await adminMi(c, playerId)) return 3000;
  return await isGunuMs(c);
}

const { tx, ayar, sayi, duz } = inv;

async function saat(c) { return sayi(duz(await ayar(c, 'seyahat_sure_saat', 1))); }
async function hanUcreti(c) { return sayi(duz(await ayar(c, 'han_ucret', 2))); }

// Oyuncunun nerede olduğu ve orada konutu var mı
async function nerede(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT p.id, p.beylik_id, p.bulundugu_beylik, p.busy_until, p.busy_reason,
            p.seyahat_bitis, p.seyahat_hedef, p.akce,
            kb.ad AS kendi_beylik, sb.ad AS bulundugu_ad
       FROM players p
       JOIN beyliks kb ON kb.id = p.beylik_id
       LEFT JOIN beyliks sb ON sb.id = p.bulundugu_beylik
      WHERE p.id=$1`, [playerId]);
  if (!p) return null;
  const { rows: konut } = await c.query(
    `SELECT 1 FROM konutlar WHERE player_id=$1 AND beylik_id=$2`,
    [playerId, p.bulundugu_beylik]);
  return { ...p, konut_var: konut.length > 0 };
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const p = await nerede(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const yolda = p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date();
    const { rows: [hedef] } = p.seyahat_hedef
      ? await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [p.seyahat_hedef])
      : { rows: [] };
    return {
      kendi_beylik: p.kendi_beylik, kendi_beylik_id: p.beylik_id,
      bulundugu: p.bulundugu_ad, bulundugu_id: p.bulundugu_beylik,
      konut_var: p.konut_var,
      han_ucreti: await hanUcreti(c),
      mesgul: p.busy_until && new Date(p.busy_until) > new Date() ? p.busy_reason : null,
      yolda: yolda ? { hedef: hedef ? hedef.ad : null, bitis: p.seyahat_bitis } : null
    };
  } finally { c.release(); }
}

// Beyliğe doğru yola çık (ücret alınmaz; yalnızca süre)
async function git(pool, playerId, beylikId) {
  return tx(pool, async c => {
    const p = await nerede(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.bulundugu_beylik === beylikId) throw new Error('Zaten bu beyliğin içindesin');
    if (p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Zaten yoldasın');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün, önce işini bitir');

    const { rows: [b] } = await c.query(`SELECT id, ad FROM beyliks WHERE id=$1`, [beylikId]);
    if (!b) throw new Error('Beylik bulunamadı');

    const sure = await saat(c);
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId));

    await c.query(
      `UPDATE players SET seyahat_bitis=$2, seyahat_hedef=$3,
              busy_until=$2, busy_reason=$4
        WHERE id=$1`, [playerId, bitis, beylikId, 'Seyahat: ' + b.ad]);
    return { hedef: b.ad, bitis, sure };
  });
}

// Yolculuk bittiğinde varış: konut yoksa han ücreti alınır
async function varis(pool, playerId) {
  return tx(pool, async c => {
    const p = await nerede(c, playerId);
    if (!p || !p.seyahat_bitis) throw new Error('Yolculuk bulunamadı');
    if (new Date(p.seyahat_bitis) > new Date()) throw new Error('Yolculuk henüz bitmedi');

    const hedef = p.seyahat_hedef;
    if (!hedef) throw new Error('Hedef bulunamadı');

    // Kendi konutu olan beyliğe varışta ücret yok
    const { rows: konut } = await c.query(
      `SELECT 1 FROM konutlar WHERE player_id=$1 AND beylik_id=$2`, [playerId, hedef]);
    let ucret = 0;
    if (!konut.length) {
      ucret = await hanUcreti(c);
      if (ucret > 0) {
        if (Number(p.akce) < ucret) throw new Error(`Han ücreti ${ucret} akçe, kasanda ${p.akce} var`);
        await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [ucret, playerId]);
      }
      await c.query(
        `INSERT INTO konaklamalar (player_id, beylik_id, ucret) VALUES ($1,$2,$3)`,
        [playerId, hedef, ucret]);
    }

    await c.query(
      `UPDATE players SET bulundugu_beylik=$2, seyahat_bitis=NULL, seyahat_hedef=NULL,
              busy_until=NULL, busy_reason=NULL
        WHERE id=$1`, [playerId, hedef]);
    const { rows: [b] } = await c.query(`SELECT ad FROM beyliks WHERE id=$1`, [hedef]);
    return { varildi: b.ad, han_ucreti: ucret, konut_var: konut.length > 0 };
  });
}

// Kendi beyliğine dönüş: ücretsiz ve aynı süre
async function don(pool, playerId) {
  return tx(pool, async c => {
    const p = await nerede(c, playerId);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (p.bulundugu_beylik === p.beylik_id) throw new Error('Zaten kendi beyliğindesin');
    if (p.seyahat_bitis && new Date(p.seyahat_bitis) > new Date())
      throw new Error('Zaten yoldasın');
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün, önce işini bitir');

    const sure = await isGunuMs(c) / (60 * 60 * 1000);
    const bitis = new Date(Date.now() + await sureHesapla(c, playerId));
    await c.query(
      `UPDATE players SET seyahat_bitis=$2, seyahat_hedef=$3,
              busy_until=$2, busy_reason='Dönüş'
        WHERE id=$1`, [playerId, bitis, p.beylik_id]);
    // Konaklama kaydını kapat
    await c.query(
      `UPDATE konaklamalar SET cikis=now()
        WHERE player_id=$1 AND cikis IS NULL`, [playerId]);
    return { hedef: p.kendi_beylik, bitis, sure };
  });
}

module.exports = { durum, git, varis, don, nerede };
