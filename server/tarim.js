// BEYLİKLER ÇAĞI - Tarla: buğday ve mısır üretimi
// Ekme 1 gün, olgunlaşma (mısır 5 / buğday 6), biçme 1 gün.
const inv = require('./inventory');
const notlar = require('./notlar');
const merkez = require('./merkez');
const sureler = require('./sureler');

// Admin oyuncular tüm işleri 1 saniyede yapar
async function adminMi(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT admin FROM players WHERE id=$1`, [playerId]);
  return !!(p && p.admin);
}
async function sureHesapla(c, playerId, saat) {
  // Admin tüm işleri 3 saniyede yapar (admin_is_sn)
  if (await adminMi(c, playerId)) {
    const sn = sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3;
    return sn * 1000;
  }
  return Number(saat) * 60 * 60 * 1000;
}

const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Oyuncu kendi beyliğinin içinde mi? Tarla yalnızca oradayken yönetilir.
async function yerindeMi(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT beylik_id, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
       FROM players WHERE id=$1`, [playerId]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return Number(p.beylik_id) === Number(p.yer_id);
}
async function yerKontrol(c, playerId) {
  // Yonetici her yerden calisir: konum ve zindan kontrolu uygulanmaz
  const { rows: [yn] } = await c.query(
    `SELECT admin FROM players WHERE id=$1`, [playerId])
    .catch(() => ({ rows: [null] }));
  if (yn && yn.admin) return;
  // Zindan: ceza suresi boyunca tarla islemi yapilamaz
  try {
    const hukuk = require('./hukuk');
    await hukuk.zindanKontrol(c, playerId);
  } catch (e) {
    if (e.message && e.message.startsWith('Zindandasın')) throw e;
  }
  if (!(await yerindeMi(c, playerId)))
    throw new Error('Tarlan kendi beyliğinde; uzaktan tarlayla işlem yapamazsın');
}


const URUN = {
  bugday: { ad: 'Buğday', simge: '🌾', olgunAnahtar: 'bugday_olgun_gun', verimAnahtar: 'verim_bugday', yedekOlgun: 6 },
  misir:  { ad: 'Mısır',  simge: '🌽', olgunAnahtar: 'misir_olgun_gun',  verimAnahtar: 'verim_misir',  yedekOlgun: 5 }
};

async function ayarlar(c) {
  return {
    limit: sayi(duz(await ayar(c, 'tarla_limit', 2))),
    ekme: await sureler.dk(c, 'ekme_dk', 60),
    bicme: await sureler.dk(c, 'bicme_dk', 60),
    bugday: await sureler.dk(c, 'bugday_olgun_dk', 360),
    misir: await sureler.dk(c, 'misir_olgun_dk', 300)
  };
}

// Gun yerine dakika: sureler modulunden okunur
const dkEkle = (dk) => new Date(Date.now() + dk * 60 * 1000);

// Tarla durumu: her tarlanın aşaması ve kalan süresi
async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const a = await ayarlar(c);
    const { rows: [p] } = await c.query(
      `SELECT b.tarla_fiyat, b.ad AS beylik_ad, b.id AS beylik_id
         FROM players p JOIN beyliks b ON b.id = p.beylik_id WHERE p.id=$1`, [playerId]);
    const { rows: tarlalar } = await c.query(
      `SELECT * FROM tarlalar WHERE player_id=$1 ORDER BY id`, [playerId]);

    const toplamGun = Math.max(1, sayi(duz(await ayar(c, 'tarla_gun_sayisi', 6))));
    const liste = tarlalar.map(t => {
      const simdi = new Date();
      const asama = t.asama;
      // Kalan sure dakika cinsinden: her asamanin kendi bitis alani var
      // Ekiliyor: olgun_beklenen = ekimBitis + olgunDk, yani ekimBitis
      // ekim suresi kadar geride kalir
      // Her asamanin kendi bitis ani var
      const hedef = asama === 'ekiliyor'  ? t.olgun_beklenen
                  : asama === 'ekili'     ? t.olgun_beklenen   // olgunlasma
                  : asama === 'biciliyor' ? t.hasat_beklenen   // bicme bitisi
                  : null;
      const kalanDk = hedef
        ? Math.max(0, Math.ceil((new Date(hedef) - simdi) / 60000)) : 0;
      // Hasat edilebilir mi? Sunucu 'olgun' dediyse ya da sure dolduysa
      const olgunMu = asama === 'olgun' || (asama === 'ekili' && kalanDk === 0);
      // Buyume gostergesi: kalan sureye gore kacinci gun
      let gun = 0;
      if (asama === 'ekili' && t.ekim && t.olgun_beklenen) {
        const bas = new Date(t.ekim).getTime();
        const bit = new Date(t.olgun_beklenen).getTime();
        const gecen = Math.min(1, Math.max(0, (simdi.getTime() - bas) / Math.max(1, bit - bas)));
        gun = Math.min(toplamGun, Math.max(1, Math.ceil(gecen * toplamGun)));
      } else if (asama === 'olgun') gun = toplamGun;
      return {
        id: t.id, urun: t.urun, asama, verim: Number(t.verim),
        gun, toplamGun,
        ekim: t.ekim, olgun_beklenen: t.olgun_beklenen, hasat_beklenen: t.hasat_beklenen,
        ekim_bitis: asama === 'ekiliyor' ? t.olgun_beklenen : null,
        kalanDk, olgunMu,
        bilgi: URUN[t.urun] || null
      };
    });

    const isciUcretUst = sayi(duz(await ayar(c, 'isci_ucret_ust_sinir', 50)));
    const yerinde = await yerindeMi(c, playerId);
    return {
      yerinde,
      uzakUyari: yerinde ? null
        : `${p.beylik_ad} beyliğindeki tarlana uzaktan işlem yapamazsın; önce oraya git`,
      tarlalar: liste,
      adet: tarlalar.length,
      limit: a.limit,
      fiyat: p.tarla_fiyat,
      isciUcretUst,
      beylik: p.beylik_ad,
      urunler: Object.entries(URUN).map(([id, u]) => ({ id, ad: u.ad, simge: u.simge })),
      sureler: {
        ekme: await sureler.dk(c, 'ekme_dk', 60),
        bicme: await sureler.dk(c, 'bicme_dk', 60),
        misir: await sureler.dk(c, 'misir_olgun_dk', 300),
        bugday: await sureler.dk(c, 'bugday_olgun_dk', 360) },
      dakika: true
    };
  } finally { c.release(); }
}

// Beylikten tarla satın al
async function tarlaAl(pool, playerId) {
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const a = await ayarlar(c);
    const { rows: [p] } = await c.query(
      `SELECT p.akce, p.beylik_id, b.tarla_fiyat, b.ad AS beylik_ad
         FROM players p JOIN beyliks b ON b.id=p.beylik_id WHERE p.id=$1 FOR UPDATE`, [playerId]);
    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM tarlalar WHERE player_id=$1`, [playerId]);
    if (Number(mevcut.n) >= a.limit)
      throw new Error(`En fazla ${a.limit} tarla alabilirsin`);
    const fiyat = Number(p.tarla_fiyat);
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [fiyat, playerId]);
    if (!rowCount) throw new Error(`Tarla fiyatı ${fiyat} akçe, kasanda ${p.akce} var`);
    await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`, [fiyat, p.beylik_id]);
    const { rows: [t] } = await c.query(
      `INSERT INTO tarlalar (player_id, beylik_id, verim) VALUES ($1,$2,$3) RETURNING id`,
      [playerId, p.beylik_id, 0.5 + Math.random() * 0.3]);
    await merkez.satisKaydet(c, p.beylik_id, 'tarla');
    return { tarlaId: t.id, fiyat, beylik: p.beylik_ad };
  });
}

// Ekim: tohum envanterden düşer, tarla 'ekili' olur
async function ek(pool, playerId, tarlaId, urun) {
  if (!URUN[urun]) throw new Error('Yalnızca buğday ya da mısır ekilebilir');
  return tx(pool, async c => {
    // Baslamis bir is varsa yenisi baslamaz: ayni anda iki is yapilamaz
    const { rows: [mg] } = await c.query(
      `SELECT busy_until, busy_reason FROM players WHERE id=$1`, [playerId]);
    if (mg && mg.busy_until && new Date(mg.busy_until) > new Date())
      throw new Error('Şu an meşgulsün: ' + (mg.busy_reason || 'bir iş yapıyorsun'));

    await yerKontrol(c, playerId);
    const a = await ayarlar(c);
    const { rows: [t] } = await c.query(
      `SELECT * FROM tarlalar WHERE id=$1 AND player_id=$2 FOR UPDATE`, [tarlaId, playerId]);
    if (!t) throw new Error('Tarla bulunamadı');
    if (t.asama !== 'bos' && t.asama !== 'toplandi')
      throw new Error('Bu tarla şu an ekime uygun değil');

    // Tohum çadırda (depo) ya da envanterde olmalı; yoksa ekim yapılmaz
    const var_ = await notlar.malzemeVarMi(c, playerId, urun, 1);
    if (!var_) {
      const mesaj = `Çadırda ${notlar.MALZEME_AD[urun] || urun} yok; ekim yapılamadı.`;
      await notlar.not(c, playerId, 'tarla', mesaj);
      throw new Error(mesaj);
    }

    // Önce depodan, sonra envanterden düş
    const { rowCount: depodan } = await c.query(
      `UPDATE depo SET adet = adet - 1
        WHERE player_id=$1 AND item_id=$2 AND adet > 1`, [playerId, urun]);
    if (depodan) {
      // depoda birden fazla vardı, düştü
    } else {
      const { rowCount: depoTam } = await c.query(
        `DELETE FROM depo WHERE player_id=$1 AND item_id=$2 AND adet = 1`, [playerId, urun]);
      if (!depoTam) await inv.dus(c, playerId, urun, 1);
    }

    const yonetici = await adminMi(c, playerId);
    const ekmeDk = await sureler.dk(c, 'ekme_dk', 60);
    // Olgunlasma = gun sayisi x bir gunun dakikasi.
    // Admin "gun sayisi" ve "bir gun" ayarini degistirir; sure ikisinden turer.
    const gunSayisi = Math.max(1, sayi(duz(await ayar(c, 'tarla_gun_sayisi', 6))));
    const birGunDk = await sureler.gunDk(c);
    const olgunDk = gunSayisi * birGunDk;
    // Ekme suresi ayri bir asama: once 'ekiliyor', sure dolunca 'ekili' olur
    // ve olgunlasma sayaci O ZAMAN baslar. Iki sure ust uste binmez.
    // Ekim suresi hasat_beklenen'de tutulur; olgunlasma bitisi olgun_beklenen'de
    const ekimBitis = yonetici ? new Date(Date.now() + 1000) : dkEkle(ekmeDk);
    const olgun = yonetici ? new Date(Date.now() + 1000) : dkEkle(ekmeDk + olgunDk);
    await c.query(
      `UPDATE tarlalar SET urun=$2, asama='ekiliyor', ekim=now(), olgun_beklenen=$3,
              hasat_beklenen=NULL WHERE id=$1`, [tarlaId, urun, olgun]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, ekimBitis, `${URUN[urun].ad} ekiyor`]).catch(() => {});
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Tarla ekiliyor',
      mesaj: `${URUN[urun].ad} · ekim ${new Date(ekimBitis).toLocaleString('tr-TR')} ·
        olgunlaşma ${new Date(olgun).toLocaleString('tr-TR')}` });
    return { tarlaId, urun, olgun_beklenen: olgun, ekim_bitis: ekimBitis };
  });
}

// Biçme/toplama: olgunlaşmış tarladan ürünü al
async function topla(pool, playerId, tarlaId) {
  return tx(pool, async c => {
    // Baslamis bir is varsa yenisi baslamaz: ayni anda iki is yapilamaz
    const { rows: [mg] } = await c.query(
      `SELECT busy_until, busy_reason FROM players WHERE id=$1`, [playerId]);
    if (mg && mg.busy_until && new Date(mg.busy_until) > new Date())
      throw new Error('Şu an meşgulsün: ' + (mg.busy_reason || 'bir iş yapıyorsun'));

    await yerKontrol(c, playerId);
    const { rows: [t] } = await c.query(
      `SELECT * FROM tarlalar WHERE id=$1 AND player_id=$2 FOR UPDATE`, [tarlaId, playerId]);
    if (!t) throw new Error('Tarla bulunamadı');
    if (t.asama !== 'ekili' && t.asama !== 'olgun')
      throw new Error('Toplanacak olgun ürün yok');
    const yonetici2 = await adminMi(c, playerId);
    if (!yonetici2 && new Date(t.olgun_beklenen) > new Date())
      throw new Error('Ürün henüz olgunlaşmadı');

    const a = await ayarlar(c);
    const { rows: [p] } = await c.query(`SELECT guc FROM players WHERE id=$1`, [playerId]);
    const aralik = duz(await ayar(c, URUN[t.urun].verimAnahtar, URUN[t.urun].yedekOlgun));
    let [min, max] = [6, 10];
    try { const v = JSON.parse(aralik); min = Number(v[0]); max = Number(v[1]); } catch {}
    const oran = 0.5 * Number(t.verim) + 0.5 * (Number(p.guc) / 250);
    const miktar = Math.max(min, Math.round(min + (max - min) * oran));

    // Bicme de sure alir: once 'biciliyor', sure dolunca urun envantere duser.
    const bicmeDk = await sureler.dk(c, 'bicme_dk', 60);
    const bicBitis = yonetici2 ? new Date(Date.now() + 1000) : dkEkle(bicmeDk);
    await c.query(
      `UPDATE tarlalar SET asama='biciliyor', hasat_beklenen=$2 WHERE id=$1`,
      [tarlaId, bicBitis]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bicBitis, 'Hasat yapıyor']).catch(() => {});
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: 'Hasat başladı',
      mesaj: `${t.urun} · biçme ${new Date(bicBitis).toLocaleString('tr-TR')}` });
    return { urun: t.urun, miktar, bicme_bitis: bicBitis };
  });
}

module.exports = { durum, tarlaAl, ek, topla, URUN };
