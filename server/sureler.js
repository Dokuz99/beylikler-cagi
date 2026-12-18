// BEYLİKLER ÇAĞI · SÜRELER
// Oyun günü ve bütün işlerin süresi burada tanımlıdır.
// SÜRE BİRİMİ: DAKİKA. Admin panelinden tek tek değiştirilebilir.
//
// Not: "gün" cinsinden tutulan eski ayarlar duruyor; onlar dakika
// ayarı tanımlıysa onu, tanımlı değilse eski değeri kullanır.
const inv = require('./inventory');
const { ayar, sayi, duz } = inv;

// Ayarların tam listesi: panelde bu sırayla görünür.
const SURELER = [
  { key: 'gun_dakika',  ad: 'Bir oyun günü',        yedek: 360,  grup: 'Genel' },
  { key: 'admin_is_sn', ad: 'Yönetici iş süresi (sn)', yedek: 3, grup: 'Genel' },

  { key: 'ekme_dk',        ad: 'Tarla: ekme',            yedek: 1,   grup: 'Tarla' },
  { key: 'bugday_olgun_dk', ad: 'Tarla: buğday olgunlaşma', yedek: 360, grup: 'Tarla' },
  { key: 'misir_olgun_dk',  ad: 'Tarla: mısır olgunlaşma',  yedek: 300, grup: 'Tarla' },
  { key: 'bicme_dk',        ad: 'Tarla: biçme',            yedek: 1,   grup: 'Tarla' },
  { key: 'merkez_hayvan_fiyat', ad: 'Merkez ağılı: hayvan fiyatı (akçe)', yedek: 100, grup: 'Beylik' },
  { key: 'merkez_hayvan_gunluk', ad: 'Merkez ağılı: günlük artış (adet)', yedek: 2, grup: 'Beylik' },
  { key: 'merkez_fiyat_tavuk', ad: 'Merkez ağılı: Tavuk alış (akçe)', yedek: 100, grup: 'Merkez Ağılı' },
  { key: 'merkez_satis_tavuk', ad: 'Merkez ağılı: Tavuk satış (akçe)', yedek: 150, grup: 'Merkez Ağılı' },
  { key: 'merkez_fiyat_koyun', ad: 'Merkez ağılı: Koyun alış (akçe)', yedek: 100, grup: 'Merkez Ağılı' },
  { key: 'merkez_satis_koyun', ad: 'Merkez ağılı: Koyun satış (akçe)', yedek: 150, grup: 'Merkez Ağılı' },
  { key: 'merkez_fiyat_inek', ad: 'Merkez ağılı: İnek alış (akçe)', yedek: 100, grup: 'Merkez Ağılı' },
  { key: 'merkez_satis_inek', ad: 'Merkez ağılı: İnek satış (akçe)', yedek: 150, grup: 'Merkez Ağılı' },
  { key: 'merkez_fiyat_dana', ad: 'Merkez ağılı: Dana alış (akçe)', yedek: 100, grup: 'Merkez Ağılı' },
  { key: 'merkez_satis_dana', ad: 'Merkez ağılı: Dana satış (akçe)', yedek: 150, grup: 'Merkez Ağılı' },
  { key: 'tarla_gun_sayisi', ad: 'Tarla: olgunlaşma gün sayısı', yedek: 3, grup: 'Tarla' },

  { key: 'yumurta_dk',   ad: 'Ağıl: yumurta',    yedek: 360, grup: 'Ağıl' },
  { key: 'sut_dk',       ad: 'Ağıl: süt',        yedek: 360, grup: 'Ağıl' },
  { key: 'yun_1gun_dk',  ad: 'Ağıl: yün (1. gün)', yedek: 360, grup: 'Ağıl' },
  { key: 'yun_2gun_dk',  ad: 'Ağıl: yün (2. gün)', yedek: 720, grup: 'Ağıl' },
  { key: 'hayvan_olgun_dk', ad: 'Ağıl: ürün olgunlaşma', yedek: 360, grup: 'Ağıl' },
  { key: 'kesim_dk',   ad: 'Ağıl: kesim',   yedek: 30, grup: 'Ağıl' },
  { key: 'kirpma_dk',  ad: 'Ağıl: kırpma',  yedek: 30, grup: 'Ağıl' },

  { key: 'balik_dk',   ad: 'Doğa: balık tutma',  yedek: 60, grup: 'Doğa' },
  { key: 'odun_dk',    ad: 'Doğa: odun kesme',   yedek: 60, grup: 'Doğa' },
  { key: 'maden_dk',   ad: 'Doğa: maden kazma',  yedek: 60, grup: 'Doğa' },

  { key: 'is_sure_dk',      ad: 'İş ilanı: işçi çalışması', yedek: 60, grup: 'İş İlanları' },
  { key: 'uretim_temel_dk', ad: 'Üretim: temel süre',       yedek: 60, grup: 'Atölye' },
  { key: 'uretim_ek_dk',    ad: 'Üretim: her ek adet (dk)', yedek: 10, grup: 'Atölye' },

  { key: 'seyahat_dk',   ad: 'Seyahat: beylikler arası yol', yedek: 60, grup: 'Seyahat' },
];

// Ayarı dakika olarak oku. Tanımlı değilse eski "gün" ayarından türet.
async function dk(c, key, yedek) {
  const tanimli = duz(await ayar(c, key, null));
  if (tanimli !== null && tanimli !== '' && tanimli !== undefined)
    return Math.max(0, sayi(tanimli));
  return Math.max(0, sayi(yedek));
}

// Oyun günü: kaç dakika sürer
async function gunDk(c) {
  const tanimli = duz(await ayar(c, 'gun_dakika', null));
  if (tanimli !== null && tanimli !== '' && tanimli !== undefined)
    return Math.max(1, sayi(tanimli));
  // Eski ayar: is_gunu_saat (saat) -> dakika
  const saat = sayi(duz(await ayar(c, 'is_gunu_saat', 6)));
  return Math.max(1, saat * 60);
}

// Milisaniye cinsinden süre: ayar dakika olarak tanımlıysa onu kullan,
// değilse eski "gün × oyun günü" hesabına düş.
async function ms(c, key, yedekDk) {
  const tanimli = duz(await ayar(c, key, null));
  if (tanimli !== null && tanimli !== '' && tanimli !== undefined)
    return Math.max(0, sayi(tanimli)) * 60 * 1000;
  return Math.max(0, sayi(yedekDk)) * 60 * 1000;
}

// Admin her işi kaç saniyede yapar
async function adminMs(c) {
  const sn = sayi(duz(await ayar(c, 'admin_is_sn', 3))) || 3;
  return sn * 1000;
}

// Panel için: bütün süreleri tek listede döndür
async function liste(pool) {
  const c = await pool.connect();
  try {
    const out = [];
    for (const s of SURELER) {
      let deger = sayi(duz(await ayar(c, s.key, s.yedek)));
      if (!Number.isFinite(deger) || deger < 0) deger = s.yedek;
      out.push({ key: s.key, ad: s.ad, grup: s.grup, deger, yedek: s.yedek });
    }
    return { sureler: out, gunDk: await gunDk(c) };
  } finally { c.release(); }
}

module.exports = { SURELER, dk, ms, gunDk, adminMs, liste };
