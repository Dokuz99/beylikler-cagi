// BEYLİKLER ÇAĞI - Ağıl: tavuk, koyun, inek, dana
// Hayvanlar beylikten satın alınır. Tavuk yumurta, koyun yün+süt, inek süt verir.
// Kesim: koyun 1-2 deri, inek 1 kg et + 1-2 deri, dana 1-3 kg et + 1-3 deri.
const inv = require('./inventory');
const sureler = require('./sureler');
const notlar = require('./notlar');
const merkez = require('./merkez');
const bildirim = require('./bildirim');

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

const { tx, ayar, sayi, duz } = inv;

// Ağıl yalnızca kurulduğu beyliğin içindeyken yönetilir
async function yerindeMi(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT beylik_id, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
       FROM players WHERE id=$1`, [playerId]);
  if (!p) throw new Error('Oyuncu bulunamadı');
  return Number(p.beylik_id) === Number(p.yer_id);
}
async function yerKontrol(c, playerId) {
  // Zindan: ceza suresi boyunca agil islemi yapilamaz
  try {
    const hukuk = require('./hukuk');
    await hukuk.zindanKontrol(c, playerId);
  } catch (e) {
    if (e.message && e.message.startsWith('Zindandasın')) throw e;
  }
  if (!(await yerindeMi(c, playerId)))
    throw new Error('Ağılın kendi beyliğinde; uzaktan ağılla işlem yapamazsın');
}


// Yer türü: tavuk KÜMESTE, koyun/inek/dana AĞILDA beslenir.
// Kümesе yalnızca tavuk alınır; ağıla tavuk alınamaz.
const TURLER = {
  tavuk: { ad: 'Tavuk', simge: '🐔', kapasiteAnahtar: 'tavuk_kapasite',
           yedek: 6, yer: 'kumes' },
  koyun: { ad: 'Koyun', simge: '🐑', kapasiteAnahtar: 'koyun_kapasite',
           yedek: 4, yer: 'agil' },
  inek:  { ad: 'İnek',  simge: '🐄', kapasiteAnahtar: 'inek_kapasite',
           yedek: 4, yer: 'agil' },
  dana:  { ad: 'Dana',  simge: '🐂', kapasiteAnahtar: 'dana_kapasite',
           yedek: 4, yer: 'agil' }
};

// Ağılın türü: tavuk seçilmişse kümes, diğerlerinde ağıl
const yerAd = (tur) => (tur === 'tavuk' ? 'kümes' : 'ağıl');
const yerAdRumuz = (tur) => (tur === 'tavuk' ? 'kümese' : 'ağıla');

async function fiyatlar(c) {
  const ham = duz(await ayar(c, 'beylik_fiyatlari_cache', '{}'));
  return ham;
}

async function agilFiyat(c, beylikId) {
  const { rows: [b] } = await c.query(`SELECT agil_fiyat FROM beyliks WHERE id=$1`, [beylikId]);
  return b ? Number(b.agil_fiyat) : 500;
}

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT p.beylik_id, b.ad AS beylik_ad, b.agil_fiyat, b.fiyatlar
         FROM players p JOIN beyliks b ON b.id=p.beylik_id WHERE p.id=$1`, [playerId]);
    const { rows: agillar } = await c.query(
      `SELECT * FROM agillar WHERE player_id=$1`, [playerId]);

    const kapasite = {};
    for (const [tur, t] of Object.entries(TURLER))
      kapasite[tur] = sayi(duz(await ayar(c, t.kapasiteAnahtar, t.yedek)));

    // Yerin türü: hayvan varsa ondan, yoksa kayıtlı türden belirlenir.
    // Hayvan sıfırlansa bile tür kaydı korunur ki liste "0 / kapasite" olarak
    // görünmeye devam etsin; yer kendiliğinden kaybolmasın.
    let hayvanlar = [];
    if (agillar.length) {
      let tur = agillar[0].hayvan_turu;
      if (!tur) {
        const { rows: [bulunan] } = await c.query(
          `SELECT tur FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE
            GROUP BY tur ORDER BY COUNT(*) DESC LIMIT 1`, [agillar[0].id]);
        if (bulunan) {
          tur = bulunan.tur;
          await c.query(`UPDATE agillar SET hayvan_turu=$2 WHERE id=$1`, [agillar[0].id, tur]);
          agillar[0].hayvan_turu = tur;
        }
      }
      if (tur && TURLER[tur]) {
        // Hayvanların yaşı: alındığı gün 0, her gün bir artar.
        // Gün yalnızca verim çarpanı için sayılır; bekleme zorunlu değil.
        const hs = await hayvanGunleri(c, agillar[0].id, tur);
        const enBuyukGun = hs.length ? Math.max(...hs.map(h => Number(h.gun) || 0)) : 0;
        const ust = Math.max(1, sayi(duz(await ayar(c, `${tur}_olgun_gun`, GUN_UST))));
        hayvanlar = [{
          tur, ad: TURLER[tur].ad, simge: TURLER[tur].simge,
          adet: hs.length, kapasite: kapasite[tur], secili: true,
          gun: Math.min(enBuyukGun, ust), ust,
          // Gün yazısı her durumda dolu: "0/6 gün", "3/6 gün" gibi
          gunMetni: gunMetni(enBuyukGun, ust),
          gunYazi: gunMetni(enBuyukGun, ust),
          // Bekleme kuralı kaldırıldı: hayvan varsa iş her zaman yapılabilir.
          hazir: hs.length > 0,
          carpan: await gunCarpan(c, Math.max(1, Math.min(enBuyukGun, ust))),
          varislar: hs.map(h => ({ id: h.id, gun: Math.min(Number(h.gun) || 0, ust),
            metin: gunMetni(h.gun, ust), hazir: true }))
        }];
      }
    }

    const f = p.fiyatlar || {};
    const { rows: [p2] } = await c.query(`SELECT guc FROM players WHERE id=$1`, [playerId]);
    const ustSinir = sayi(duz(await ayar(c, 'isci_ucret_ust_sinir', 50)));
    const minO = sayi(duz(await ayar(c, 'guc_orani_min', 0.5)));
    const maxO = sayi(duz(await ayar(c, 'guc_orani_max', 1.5)));
    const olcek = minO + (maxO - minO) * (Number(p2 ? p2.guc : 0) / 250);

    // Ağılda kalan hayvan sayısı doğrudan veritabanından sayılır:
    // seçili tür kaydı eski kalsa bile toplam doğru çıkar.
    let hayvanToplam = 0;
    if (agillar.length) {
      const { rows: [top] } = await c.query(
        `SELECT COUNT(*) AS n FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE`,
        [agillar[0].id]);
      hayvanToplam = Number(top.n);
      // Tür kaydı KORUNUR: hayvanlar kesilse bile yer kaybolmaz,
      // "0 / kapasite" olarak görünür ve yıkma seçeneği çıkar.
    }

    return {
      agilVar: agillar.length > 0,
      // Yer adı: içinde tavuk varsa KÜMES, diğer hayvanlarda AĞIL.
      // Hiç hayvan yoksa tür henüz belirlenmediği için 'Ağıl / kümes' denir.
      yerAd: !agillar.length ? null
        : (agillar[0].hayvan_turu === 'tavuk' ? 'Kümes'
          : agillar[0].hayvan_turu ? 'Ağıl' : 'Ağıl / kümes'),
      yerAdKucuk: !agillar.length ? null
        : (agillar[0].hayvan_turu === 'tavuk' ? 'kümes'
          : agillar[0].hayvan_turu ? 'ağıl' : 'ağıl / kümes'),
      tavukVar: agillar.length && Number(hayvanToplam) > 0
        && agillar[0].hayvan_turu === 'tavuk',
      agilId: agillar.length ? agillar[0].id : null,
      hayvanToplam,
      agil: agillar[0] || null,
      agilFiyat: Number(p.agil_fiyat),
      agilYenilemeUcret: sayi(duz(await ayar(c, 'agil_yenileme_ucret', 50))),
      agilYenilemeHak: duz(await ayar(c, 'agil_yenileme_hak', '0')) === '1',
      beylik: p.beylik_ad, beylik_id: p.beylik_id,
      hayvanlar: hayvanlar.map(h => ({ ...h,
        secili: agillar.length && agillar[0].hayvan_turu === h.tur,
        adetYazi: `${h.adet} / ${h.kapasite}`,
        gunYazi: h.gunMetni })),
      hayvanTuruAd: agillar.length && agillar[0].hayvan_turu
        ? TURLER[agillar[0].hayvan_turu].ad : null,
      bekleyen: await bekleyenIs(c, playerId),
      olcek: Number(olcek.toFixed(2)),
      isciUcretUst: ustSinir,
      fiyatlar: {
        tavuk: Number(f.tavuk || 30), koyun: Number(f.koyun || 120),
        inek: Number(f.inek || 300), dana: Number(f.dana || 250)
      },
      kapasite,
      gunUst: GUN_UST,
      // Gün çarpanları: 1. gün 1.00 · her gün +0.35 · 6. gün 2.75
      gunCarpanlari: await (async () => {
        const o = {};
        for (let g = 1; g <= GUN_UST; g++) o[g] = await gunCarpan(c, g);
        return o;
      })(),
      kurallar: {
        tavuk: 'Alındıktan 1 gün sonra yumurta; bekledikçe verim artar',
        koyun: 'Alındıktan 1 gün sonra süt ve deri; bekledikçe verim artar',
        inek: 'Alındıktan 1 gün sonra süt; bekledikçe verim artar',
        dana: 'Alındıktan 1 gün sonra kesilebilir; bekledikçe et ve deri artar'
      }
    };
  } finally { c.release(); }
}

// Beylikten ağıl satın al
// tur: 'agil' | 'kumes'. Kumes kucuk ve ucuzdur; ikisi ayri alinir.
async function agilAl(pool, playerId, tur) {
  tur = (tur === 'kumes') ? 'kumes' : 'agil';
  const kumesMi = tur === 'kumes';
  const limitAnahtar = kumesMi ? 'kumes_limit' : 'agil_limit';
  const fiyatAnahtar = kumesMi ? 'kumes_fiyat' : 'agil_fiyat';
  const yenilemeAnahtar = kumesMi ? 'kumes_yenileme_hak' : 'agil_yenileme_hak';
  const yenilemeUcretAnahtar = kumesMi ? 'kumes_yenileme_ucret' : 'agil_yenileme_ucret';

  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const limit = sayi(duz(await ayar(c, limitAnahtar, 1)));
    const { rows: [p] } = await c.query(
      `SELECT p.akce, p.beylik_id, b.agil_fiyat, b.ad AS beylik_ad
         FROM players p JOIN beyliks b ON b.id=p.beylik_id WHERE p.id=$1 FOR UPDATE`, [playerId]);
    // Kümes fiyatı ayrı ayarla belirlenir; tanımlı değilse ağıl fiyatının yarısı
    const kumesFiyat = kumesMi
      ? sayi(duz(await ayar(c, 'kumes_fiyat', Math.max(1, Math.floor(Number(p.agil_fiyat) / 2)))))
      : Number(p.agil_fiyat);
    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM agillar WHERE player_id=$1 AND COALESCE(hayvan_turu,'agil') = $2`,
      [playerId, kumesMi ? 'tavuk' : 'x']).catch(() => ({ rows: [{ n: 0 }] }));
    if (Number(mevcut.n) >= limit)
      throw new Error(`En fazla ${limit} ${kumesMi ? 'kümes' : 'ağıl'} alabilirsin`);

    // Ağıl daha önce yıkıldıysa yenileme ücreti alınır; ilk kurulumda tam fiyat
    const yenilemeHak = duz(await ayar(c, yenilemeAnahtar, '0')) === '1';
    const yenilemeUcret = sayi(duz(await ayar(c, yenilemeUcretAnahtar, 50)));
    const fiyat = yenilemeHak ? yenilemeUcret : kumesFiyat;
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [fiyat, playerId]);
    if (!rowCount) throw new Error(`Ağıl fiyatı ${fiyat} akçe, kasanda ${p.akce} var`);
    await c.query(`UPDATE beyliks SET hazine = hazine + $1 WHERE id=$2`, [fiyat, p.beylik_id]);
    const { rows: [a] } = await c.query(
      `INSERT INTO agillar (player_id, beylik_id, hayvan_turu) VALUES ($1,$2,$3) RETURNING id`,
      [playerId, p.beylik_id, kumesMi ? 'tavuk' : null])
      .catch(async () => {
        // hayvan_turu sutunu yoksa sutunsuz ekle
        const r = await c.query(
          `INSERT INTO agillar (player_id, beylik_id) VALUES ($1,$2) RETURNING id`,
          [playerId, p.beylik_id]);
        return r;
      });
    await merkez.satisKaydet(c, p.beylik_id, kumesMi ? 'kumes' : 'agil');

    // Yenileme hakkı kullanıldı; bir sonraki kurulum yine tam fiyattır
    if (yenilemeHak) {
      await c.query(
        `INSERT INTO game_config (key, value) VALUES ($1, '0')
         ON CONFLICT (key) DO UPDATE SET value = '0'`, [yenilemeAnahtar])
        .catch(e => { if (e.code !== '42P01') throw e; });
    }
    return { agilId: a.id, fiyat, beylik: p.beylik_ad, yenilendi: yenilemeHak,
      tur, yerAd: kumesMi ? 'Kümes' : 'Ağıl' };
  });
}

// Beylikten hayvan satın al
// BEYLIK MERKEZINDEN alim: beylik havuzundan duser, oyuncunun kesesinden oder
async function merkezdenAl(pool, playerId, tur) {
  if (!TURLER[tur]) throw new Error('Geçersiz hayvan');
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [a] } = await c.query(
      `SELECT a.*, b.fiyatlar FROM agillar a JOIN beyliks b ON b.id=a.beylik_id
        WHERE a.player_id=$1 FOR UPDATE`, [playerId]);
    if (!a) throw new Error('Önce ağıl ya da kümes almalısın');

    const { rows: [havuz] } = await c.query(
      `SELECT adet FROM beylik_hayvan WHERE beylik_id=$1 AND tur=$2 FOR UPDATE`,
      [a.beylik_id, tur]);
    if (!havuz || Number(havuz.adet) < 1)
      throw new Error(`Beylik merkezinde ${TURLER[tur].ad.toLowerCase()} kalmadı`);

    const f = a.fiyatlar || {};
    const fiyat = Number(f[tur] || 0);
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [fiyat, playerId]);
    if (!rowCount) throw new Error(`Fiyat ${fiyat} akçe, akçen yetmiyor`);

    await c.query(
      `UPDATE beylik_hayvan SET adet = adet - 1 WHERE beylik_id=$1 AND tur=$2`,
      [a.beylik_id, tur]);
    await c.query(`INSERT INTO hayvanlar (agil_id, tur) VALUES ($1,$2)`, [a.id, tur]);
    await merkez.satisKaydet(c, a.beylik_id, tur);
    return { tur, fiyat, kaynak: 'merkez' };
  });
}

async function hayvanAl(pool, playerId, tur) {
  if (!TURLER[tur]) throw new Error('Geçersiz hayvan');
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [a] } = await c.query(
      `SELECT a.*, b.fiyatlar, b.ad AS beylik_ad
         FROM agillar a JOIN beyliks b ON b.id=a.beylik_id
        WHERE a.player_id=$1 FOR UPDATE`, [playerId]);
    if (!a) throw new Error('Önce ağıl ya da kümes almalısın');

    // YER KURALI: kümesе yalnızca tavuk alınır; ağılda tavuk beslenmez.
    if (tur === 'tavuk' && a.hayvan_turu && a.hayvan_turu !== 'tavuk')
      throw new Error('Bu yer ağıl; kümeste tavuk beslenir. Tavuk için kümes kur.');
    if (tur !== 'tavuk' && a.hayvan_turu === 'tavuk')
      throw new Error(`Bu yer kümes; kümese yalnızca tavuk alınır. ${TURLER[tur].ad} için ağıl gerekir.`);

    // TEK ÇEŞİT KURALI: ağıla hangi hayvan alındıysa, HEPSİ KESİLENE KADAR
    // o çeşit alınır. Kural ayarına bağlı DEĞİLDİR ve kapatılamaz.
    // Yerin türü, ağılda sağ bir hayvan kaldığı sürece değişmez.
    const { rows: [canli] } = await c.query(
      `SELECT COUNT(*) AS n FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE`, [a.id]);
    const yerTur = a.hayvan_turu
      || (Number(canli.n) > 0
        ? (await c.query(
            `SELECT tur FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE
              ORDER BY id LIMIT 1`, [a.id])).rows[0].tur
        : null);

    // Agil BOSSA tur kaydi serbest birakilir: oyuncu istedigi hayvani alabilir
    if (yerTur && Number(canli.n) === 0) {
      await c.query(`UPDATE agillar SET hayvan_turu=NULL WHERE id=$1`, [a.id]);
      a.hayvan_turu = null;
    }
    const yerTur2 = Number(canli.n) > 0 ? yerTur : null;
    if (yerTur2 && yerTur2 !== tur) {
      const kalan = Number(canli.n);
      throw new Error(`${TURLER[tur].ad} alınamaz: bu ${yerAd(yerTur2)} ${TURLER[yerTur2].ad.toLowerCase()} için ayarlı. `
        + (kalan > 0
          ? `Ağılda ${kalan} adet sağ ${TURLER[yerTur].ad.toLowerCase()} var; `
            + 'çeşidi değiştirmek için önce hepsini kesmelisin.'
          : 'Çeşit değiştirmek için ağılı yıkıp yeniden kurmalısın.'));
    }

    // Tür yalnızca ağıl tamamen boşken belirlenir.
    if (!yerTur) {
      await c.query(`UPDATE agillar SET hayvan_turu=$2 WHERE id=$1`, [a.id, tur]);
      a.hayvan_turu = tur;
    }

    const kapasite = sayi(duz(await ayar(c, TURLER[tur].kapasiteAnahtar, TURLER[tur].yedek)));
    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM hayvanlar WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE`,
      [a.id, tur]);
    if (Number(mevcut.n) >= kapasite)
      throw new Error(`${yerAd(tur) === 'kümes' ? 'Kümeste' : 'Ağılda'} en fazla ${kapasite
        } ${TURLER[tur].ad.toLowerCase()} beslenir`);

    const f = a.fiyatlar || {};
    const fiyat = Number(f[tur] || 0);
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [fiyat, playerId]);
    if (!rowCount) throw new Error(`Fiyat ${fiyat} akçe, akçen yetmiyor`);

    // Once beylik havuzundan dus; orada yoksa satis yine gecer
    await c.query(
      `UPDATE beylik_hayvan SET adet = adet - 1
        WHERE beylik_id=$1 AND tur=$2 AND adet > 0`, [a.beylik_id, tur]).catch(() => {});
    await c.query(`INSERT INTO hayvanlar (agil_id, tur) VALUES ($1,$2)`, [a.id, tur]);
    await merkez.satisKaydet(c, a.beylik_id, tur);
    return { tur, fiyat, adet: Number(mevcut.n) + 1, kapasite };
  });
}

// --- HAYVAN GÜNÜ -------------------------------------------------------------
// Hayvanların gün listesi. 'alindi' sütunu yoksa (eski kurulum) sorgu
// çökmesin: gün 0 kabul edilir, liste yine döner.
async function hayvanGunleri(c, agilId, tur) {
  try {
    const { rows } = await c.query(
      `SELECT id,
              GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - alindi)) / 86400))::int AS gun
         FROM hayvanlar
        WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE
        ORDER BY alindi, id`, [agilId, tur]);
    return rows;
  } catch (e) {
    if (e.code !== '42703') throw e;
    const { rows } = await c.query(
      `SELECT id, 0 AS gun FROM hayvanlar
        WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE ORDER BY id`, [agilId, tur]);
    return rows;
  }
}

// Hayvan alındığı gün 0 sayılır. Ertesi gün 1 olur.
// Bekleme kuralı yok; gün yalnızca verim çarpanı için sayılır.
// Verim günle artar: her gün için ayrı bir çarpan ayardan okunur.
const GUN_UST = 6;                       // dana için en fazla 6 gün

async function hayvanGun(c, hayvanId) {
  const { rows: [h] } = await c.query(
    `SELECT id, tur, alindi, olgun_gun FROM hayvanlar WHERE id=$1`, [hayvanId]);
  if (!h) return null;
  const baslangic = h.alindi ? new Date(h.alindi) : new Date();
  const gun = Math.max(0, Math.floor((Date.now() - baslangic.getTime()) / 86400000));
  const ust = sayi(duz(await ayar(c, `${h.tur}_olgun_gun`, GUN_UST)));
  return { id: h.id, tur: h.tur, gun, ust: Math.max(1, ust), alindi: h.alindi };
}

// Günün verim çarpanı: hayvan_gun_1 ... hayvan_gun_6 ayarlarından okunur.
// Tanımlı değilse gün sayısı kadar artan doğal bir çarpan kullanılır.
async function gunCarpan(c, gun) {
  const g = Math.max(1, Math.min(GUN_UST, Number(gun) || 1));
  const tanimli = duz(await ayar(c, `hayvan_gun_${g}`, null));
  if (tanimli !== null && String(tanimli).trim() !== '')
    return Math.max(0.1, Number(tanimli) || 1);
  return Number((1 + (g - 1) * 0.35).toFixed(2));   // 1 → 1.00 · 6 → 2.75
}

// Hayvanın kalan gün metni: "3/6 gün"
function gunMetni(gun, ust) {
  return `${Math.min(Number(gun) || 0, ust)}/${ust} gün`;
}

// Güç ölçeği: 0.5 - 1.5 arası, Güç 250'ye göre
async function gucOlcek(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT guc FROM players WHERE id=$1`, [playerId]);
  const min = sayi(duz(await ayar(c, 'guc_orani_min', 0.5)));
  const max = sayi(duz(await ayar(c, 'guc_orani_max', 1.5)));
  const guc = Number(p ? p.guc : 0);
  return min + (max - min) * (guc / 250);
}

const rast = ([mn, mx]) => mn + Math.floor(Math.random() * (mx - mn + 1));
async function aralik(c, anahtar, yedek) {
  const ham = duz(await ayar(c, anahtar, yedek));
  try { const v = JSON.parse(ham); return [Number(v[0]), Number(v[1])]; }
  catch { return [Number(ham) || 1, Number(ham) || 1]; }
}

// --- SÜRELİ İŞLER ---------------------------------------------------------
// tip: 'sut' | 'kesim' | 'kirpma' | 'yumurta'
// Bekleme kuralı yok: hayvan varsa iş yapılır.

// Hayvan çeşidini değiştir: ağıl boşsa 50 akçe karşılığında çeşit sıfırlanır
async function cesitDegistir(pool, playerId) {
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [a] } = await c.query(
      `SELECT * FROM agillar WHERE player_id=$1 FOR UPDATE`, [playerId]);
    if (!a) throw new Error('Önce ağıl almalısın');
    if (a.kilitli) throw new Error('Ağıl şu an bir iş için kilitli');

    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE`, [a.id]);
    if (Number(mevcut.n) > 0)
      throw new Error('Ağılda hayvan var; çeşidi değiştirmek için önce hepsini kesmelisin');

    const ucret = sayi(duz(await ayar(c, 'cesit_degistir_ucret', 50)));
    const { rowCount } = await c.query(
      `UPDATE players SET akce = akce - $1 WHERE id=$2 AND akce >= $1`, [ucret, playerId]);
    if (!rowCount) throw new Error(`Çeşit değiştirme ücreti ${ucret} akçe, akçen yetmiyor`);

    await c.query(`UPDATE agillar SET hayvan_turu = NULL WHERE id=$1`, [a.id]);
    return { degisti: true, ucret, onceki: a.hayvan_turu };
  });
}

async function isBaslat(pool, playerId, tip, tur) {
  if (!['sut', 'kesim', 'kirpma', 'yumurta'].includes(tip)) throw new Error('Geçersiz iş');
  if (!TURLER[tur]) throw new Error('Geçersiz hayvan');
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [a] } = await c.query(
      `SELECT * FROM agillar WHERE player_id=$1 FOR UPDATE`, [playerId]);
    if (!a) throw new Error('Önce ağıl almalısın');

    const { rows: [p] } = await c.query(
      `SELECT busy_until, busy_reason FROM players WHERE id=$1`, [playerId]);
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');

    // İşle uyumlu hayvan var mı
    if (tip === 'yumurta' && tur !== 'tavuk') throw new Error('Yumurta yalnızca tavuktan toplanır');
    if (tip === 'kirpma' && tur !== 'koyun') throw new Error('Yün yalnızca koyundan kırpılır');
    if (tip === 'sut' && !['koyun', 'inek'].includes(tur))
      throw new Error('Süt yalnızca koyun ve inekten sağılır');

    // Bekleme kuralı YOK: hayvan alınır alınmaz iş yapılabilir.
    // Yalnızca hayvanın gerçekten ağılda olması yeterli.
    const { rows: [adet] } = await c.query(
      `SELECT COUNT(*) AS n FROM hayvanlar
        WHERE agil_id=$1 AND tur=$2 AND kesildi=FALSE`, [a.id, tur]);
    if (Number(adet.n) < 1)
      throw new Error(`Ağılda ${TURLER[tur].ad.toLowerCase()} yok. `
        + 'Önce Beylik Merkezi\'nden hayvan al.');

    // Araç: kesim ve kırpma BIÇAK, süt sağma KOVA ister.
    // Yumurta toplamada araç gerekmez; el yeterlidir.
    let arac = null;
    if (tip === 'kesim' || tip === 'kirpma') arac = 'bicak';
    else if (tip === 'sut') arac = 'kova';
    if (arac) {
      const var_ = await notlar.malzemeVarMi(c, playerId, arac, 1);
      if (!var_) {
        const aracAd = arac === 'bicak' ? 'bıçak' : 'kova';
        const mesaj = `Elinde ${aracAd} yok; ${tip === 'sut' ? 'süt sağma'
          : tip === 'kesim' ? 'kesim' : 'kırpma'} için ${aracAd} gerekir.`;
        await notlar.not(c, playerId, 'agil', mesaj);
        throw new Error(mesaj);
      }
    }

    const anahtar = tip === 'sut' ? 'sut_dk'
                  : tip === 'kesim' ? 'kesim_dk'
                  : tip === 'kirpma' ? 'kirpma_dk' : 'yumurta_dk';
    const yedek = tip === 'yumurta' ? 10 : 30;
    const dk = sayi(duz(await ayar(c, anahtar, yedek)));
    // Admin tüm işleri 3 saniyede yapar; diğerleri normal süreyi bekler
    const adminSn = sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3;
    const bitis = (await adminMi(c, playerId))
      ? new Date(Date.now() + adminSn * 1000)
      : new Date(Date.now() + dk * 60 * 1000);

    // Araç yalnızca katalogda varsa yazılır; yumurta gibi araçsız işlerde
    // alan boş kalır (calismalar.arac_id NULL kabul eder).
    let aracKayit = null;
    if (arac) {
      const { rows: [it] } = await c.query(`SELECT id FROM items WHERE id=$1`, [arac]);
      aracKayit = it ? arac : null;
    }
    // urun_id items tablosuna baglidir: hayvan urunu katalogda yoksa
    // kayit patlamasin diye once katalog kontrol edilir.
    const { rows: [varMi] } = await c.query(`SELECT id FROM items WHERE id=$1`, [tur]);
    const calUrun = varMi ? tur : null;
    const { rows: [cal] } = await c.query(
      `INSERT INTO calismalar (player_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,$4,0,$5) RETURNING id, bitis`,
      [playerId, tip + '_' + tur, calUrun, aracKayit, bitis]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, `Ağıl işi: ${tip} (${tur}) → ${cal.id}`]);
    return { calismaId: cal.id, tip, tur, dk, bitis };
  });
}

// Bekleyen ağıl işini tamamla: çıkan ürünler Güç'e göre ölçeklenir
async function isBitir(pool, playerId) {
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [cal] } = await c.query(
      `SELECT * FROM calismalar WHERE player_id=$1 AND bitti=FALSE
        AND tip LIKE '%\_%' ORDER BY basladi DESC LIMIT 1 FOR UPDATE`, [playerId]);
    if (!cal) throw new Error('Bekleyen ağıl işi yok');
    if (!(await adminMi(c, playerId)) && new Date(cal.bitis) > new Date())
      throw new Error('İş süresi henüz dolmadı');

    const [tip, tur] = cal.tip.split('_');
    const olcek = await gucOlcek(c, playerId);
    const kisi = sayi(duz(await ayar(c, tur === 'tavuk' ? 'yumurta_tavuk_miktar'
      : tur === 'inek' ? 'sut_inek_miktar' : 'sut_inek_miktar', 2)));

    // GÜN ÇARPANI: hayvan ne kadar beklediyse verim o kadar artar.
    // İşin başladığı andaki en yaşlı hayvanın günü esas alınır.
    const { rows: [yasli] } = await c.query(
      `SELECT GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - alindi)) / 86400))::int AS gun
         FROM hayvanlar
        WHERE agil_id=(SELECT id FROM agillar WHERE player_id=$1)
          AND tur=$2 AND kesildi=FALSE
        ORDER BY alindi, id LIMIT 1`, [playerId, tur])
      .catch(async () => ({ rows: [{ gun: 1 }] }));
    const gun = Math.min(GUN_UST, Math.max(1, Number(yasli && yasli.gun) || 1));
    const gunCarpani = await gunCarpan(c, gun);
    const verilen = {};

    if (tip === 'yumurta') {
      const n = Math.max(1, Math.round(kisi * olcek * gunCarpani));
      await inv.ekle(c, playerId, 'yumurta', n); verilen.yumurta = n;
    } else if (tip === 'sut') {
      const n = Math.max(1, Math.round(kisi * olcek * gunCarpani));
      await inv.ekle(c, playerId, 'sut', n); verilen.sut = n;
    } else if (tip === 'kirpma') {
      // 2 günde bir 5, 1 günde 2 — hangisi geçtiyse
      const { rows: [son] } = await c.query(
        `SELECT MAX(bitis) AS son FROM calismalar
          WHERE player_id=$1 AND tip LIKE 'kirpma%' AND bitti=TRUE`, [playerId]);
      const gunFarki = son && son.son
        ? Math.floor((Date.now() - new Date(son.son)) / 86400000) : 2;
      const taban = gunFarki >= 2
        ? sayi(duz(await ayar(c, 'yun_2gun', 5)))
        : sayi(duz(await ayar(c, 'yun_1gun', 2)));
      const n = Math.max(1, Math.round(taban * olcek * gunCarpani));
      await inv.ekle(c, playerId, 'yun', n); verilen.yun = n;
    } else if (tip === 'kesim') {
      let et = 0, deri = 0;
      if (tur === 'tavuk') {
        // Tavuk kesilince 1 adet but çıkar (tam sayı; küsurat gösterilmez)
        const adet = Math.max(1, Math.round(
          sayi(duz(await ayar(c, 'tavuk_but_kg', 1))) * gunCarpani));
        await inv.ekle(c, playerId, 'but', adet);
        verilen.but = adet;
      } else if (tur === 'koyun') {
        et = rast(await aralik(c, 'dana_kesim_et', '[1,3]'));
        deri = rast(await aralik(c, 'dana_kesim_deri', '[1,3]'));
      }
      else if (tur === 'inek') {
        et = sayi(duz(await ayar(c, 'inek_kesim_et', 1)));
        deri = rast(await aralik(c, 'inek_kesim_deri', '[1,2]'));
      } else if (tur === 'dana') {
        et = rast(await aralik(c, 'dana_kesim_et', '[1,3]'));
        deri = rast(await aralik(c, 'dana_kesim_deri', '[1,3]'));
      }
      et = Math.max(0, Math.round(et * olcek * gunCarpani));
      // Deri yalnızca koyun, inek ve danadan çıkar; tavukta deri yoktur.
      deri = deri > 0 ? Math.max(1, Math.round(deri * olcek * gunCarpani)) : 0;
      if (et) { await inv.ekle(c, playerId, 'et', et); verilen.et = et; }
      if (deri) { await inv.ekle(c, playerId, 'deri', deri); verilen.deri = deri; }

      const { rows: [h] } = await c.query(
        `SELECT h.id FROM hayvanlar h JOIN agillar a ON a.id=h.agil_id
          WHERE a.player_id=$1 AND h.tur=$2 AND h.kesildi=FALSE
          ORDER BY h.id LIMIT 1 FOR UPDATE`, [playerId, tur]);
      if (h) await c.query(`UPDATE hayvanlar SET kesildi=TRUE WHERE id=$1`, [h.id]);
    }

    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [playerId]);
    return { tip, tur, verilen, olcek: Number(olcek.toFixed(2)),
      gun, gunMetni: gunMetni(gun, GUN_UST), gunCarpani };
  });
}

// Bekleyen iş bilgisi (durum ekranı için)
async function bekleyenIs(c, playerId) {
  const { rows } = await c.query(
    `SELECT id, tip, bitis FROM calismalar WHERE player_id=$1 AND bitti=FALSE
      AND tip LIKE '%\_%' ORDER BY basladi DESC LIMIT 1`, [playerId]);
  return rows.length ? rows[0] : null;
}


// Ağılı yık: yalnızca ağılda hiç hayvan yokken yapılır.
// Ağıl silinir ve yer açılır; oyuncu yeni ağıl kurup istediği hayvanı alabilir.
async function agilYik(pool, playerId) {
  return tx(pool, async c => {
    await yerKontrol(c, playerId);
    const { rows: [a] } = await c.query(
      `SELECT * FROM agillar WHERE player_id=$1 FOR UPDATE`, [playerId]);
    if (!a) throw new Error('Ağılın ya da kümesin yok');
    const yer = a.hayvan_turu === 'tavuk' ? 'Kümes' : 'Ağıl';
    if (a.kilitli) throw new Error(`${yer} şu an bir iş için kilitli; önce işi bitir`);

    const { rows: [mevcut] } = await c.query(
      `SELECT COUNT(*) AS n FROM hayvanlar WHERE agil_id=$1 AND kesildi=FALSE`, [a.id]);
    if (Number(mevcut.n) > 0)
      throw new Error(`${yer}de ${mevcut.n} hayvan var; yıkmak için önce hepsini kesmelisin`);

    // Açık iş ilanı varsa kapat, ağıl kilidi kalmasın
    await c.query(
      `UPDATE ilanlar SET aktif=FALSE WHERE agil_id=$1 AND aktif=TRUE`, [a.id])
      .catch(e => { if (e.code !== '42703' && e.code !== '42P01') throw e; });

    // Hayvan kayıtları kesilmişse silinir, ağıl kaldırılır
    await c.query(`DELETE FROM hayvanlar WHERE agil_id=$1`, [a.id]);
    await c.query(`DELETE FROM agillar WHERE id=$1`, [a.id]);

    // Yenileme hakkı: ağıl yıkıldı, bir sonraki kurulum indirimli olur
    await c.query(
      `INSERT INTO game_config (key, value) VALUES ('agil_yenileme_hak', '1')
       ON CONFLICT (key) DO UPDATE SET value = '1'`)
      .catch(e => { if (e.code !== '42P01') throw e; });

    const yikilanYer = a.hayvan_turu === 'tavuk' ? 'Kümes' : 'Ağıl';
    await bildirim.ekle(c, { playerId, tur: 'islem', baslik: `${yikilanYer} yıkıldı`,
      mesaj: `Yeni ${yikilanYer.toLowerCase()} kurup istediğin hayvanı alabilirsin` });
    return { yikildi: true, agilId: a.id, yer: yikilanYer };
  });
}

module.exports = { durum, agilAl, agilYik, hayvanAl, merkezdenAl, cesitDegistir, isBaslat, isBitir, bekleyenIs,
  gucOlcek, TURLER };
