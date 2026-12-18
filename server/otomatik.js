// BEYLİKLER ÇAĞI - Bitmiş işleri kendiliğinden teslim et
// Süresi dolan üretim, tarla, ağıl ve doğa işleri ile iş ilanı çalışmaları
// oyuncu düğmeye basmadan tamamlanır; ürün ve ücret kendiliğinden verilir.
// Bu iş her dakika çalışır; oyuncu oyunda olmasa da işler yürür.
const inv = require('./inventory');
const notlar = require('./notlar');
const bildirim = require('./bildirim');
const seyahat = require('./seyahat');
const { tx, ayar, sayi, duz } = inv;

// Küçük yardımcılar (diğer modüllerle aynı biçim)
const rast = ([mn, mx]) => mn + Math.floor(Math.random() * (mx - mn + 1));
async function aralik(c, anahtar, yedek) {
  const ham = duz(await ayar(c, anahtar, yedek));
  try { const v = JSON.parse(ham); return [Number(v[0]), Number(v[1])]; }
  catch { return [Number(ham) || 1, Number(ham) || 1]; }
}
async function gucOlcek(c, playerId) {
  const { rows: [p] } = await c.query(`SELECT guc FROM players WHERE id=$1`, [playerId]);
  const min = sayi(duz(await ayar(c, 'guc_orani_min', 0.5)));
  const max = sayi(duz(await ayar(c, 'guc_orani_max', 1.5)));
  return min + (max - min) * (Number(p ? p.guc : 0) / 250);
}

async function malzemeVarMi(c, playerId, itemId, adet) {
  const { rows: [r] } = await c.query(
    `SELECT COALESCE((SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2),0)
          + COALESCE((SELECT adet FROM depo WHERE player_id=$1 AND item_id=$2),0) AS toplam`,
    [playerId, itemId]);
  return Number(r ? r.toplam : 0) >= adet;
}

// --- ÜRETİM (atölye) ---------------------------------------------------------
async function uretimBitir(c, cal) {
  // tip: 'uretim:urunId:adet' — adet yoksa 1
  const parca = String(cal.tip).split(':');
  const adet = Math.max(1, Number(parca[2] || 1));
  await inv.ekle(c, cal.player_id, cal.urun_id, adet);
  const { rows: [it] } = await c.query(`SELECT ad, simge FROM items WHERE id=$1`, [cal.urun_id]);
  await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
  await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
  await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'Üretim tamamlandı',
    mesaj: `${it ? it.simge + ' ' + it.ad : cal.urun_id} envanterine girdi` });
  return `${it ? it.ad : cal.urun_id} → envanter`;
}

// --- AĞIL / KÜMES İŞİ --------------------------------------------------------
async function agilBitir(c, cal) {
  const [tip, tur] = cal.tip.split('_');
  const olcek = await gucOlcek(c, cal.player_id);
  const kisi = sayi(duz(await ayar(c, tur === 'tavuk' ? 'yumurta_tavuk_miktar'
    : tur === 'inek' ? 'sut_inek_miktar' : 'sut_koyun_miktar', 2)));
  const verilen = {};

  if (tip === 'yumurta') {
    const n = Math.max(1, Math.round(kisi * olcek));
    await inv.ekle(c, cal.player_id, 'yumurta', n); verilen.yumurta = n;
  } else if (tip === 'sut') {
    const n = Math.max(1, Math.round(kisi * olcek));
    await inv.ekle(c, cal.player_id, 'sut', n); verilen.sut = n;
  } else if (tip === 'kirpma') {
    const { rows: [son] } = await c.query(
      `SELECT MAX(basladi) AS son FROM calismalar
        WHERE player_id=$1 AND tip=$2 AND bitti=TRUE`, [cal.player_id, cal.tip]);
    const gunFarki = son && son.son ? 2 : 1;
    const taban = gunFarki >= 2
      ? sayi(duz(await ayar(c, 'yun_2gun', 5)))
      : sayi(duz(await ayar(c, 'yun_1gun', 2)));
    const n = Math.max(1, Math.round(taban * olcek));
    await inv.ekle(c, cal.player_id, 'yun', n); verilen.yun = n;
  } else if (tip === 'kesim') {
    let et = 0, deri = 0;
    if (tur === 'tavuk') {
      const adet = Math.max(1, Math.round(sayi(duz(await ayar(c, 'tavuk_but_kg', 1)))));
      await inv.ekle(c, cal.player_id, 'but', adet); verilen.but = adet;
    } else if (tur === 'koyun') deri = rast(await aralik(c, 'koyun_kesim_deri', '[1,2]'));
    else if (tur === 'inek') {
      et = sayi(duz(await ayar(c, 'inek_kesim_et', 1)));
      deri = rast(await aralik(c, 'inek_kesim_deri', '[1,2]'));
    } else if (tur === 'dana') {
      et = rast(await aralik(c, 'dana_kesim_et', '[1,3]'));
      deri = rast(await aralik(c, 'dana_kesim_deri', '[1,3]'));
    }
    et = Math.max(0, Math.round(et * olcek));
    deri = deri > 0 ? Math.max(1, Math.round(deri * olcek)) : 0;
    if (et) { await inv.ekle(c, cal.player_id, 'et', et); verilen.et = et; }
    if (deri) { await inv.ekle(c, cal.player_id, 'deri', deri); verilen.deri = deri; }

    const { rows: [h] } = await c.query(
      `SELECT h.id FROM hayvanlar h JOIN agillar a ON a.id=h.agil_id
        WHERE a.player_id=$1 AND h.tur=$2 AND h.kesildi=FALSE
        ORDER BY h.id LIMIT 1 FOR UPDATE`, [cal.player_id, tur]);
    if (h) await c.query(`UPDATE hayvanlar SET kesildi=TRUE WHERE id=$1`, [h.id]);
  }

  // Ağılın kilidi kalmasın: iş bitti, yeni hayvan alınabilir ya da yer yıkılabilir
  await c.query(`UPDATE agillar SET kilitli=FALSE WHERE player_id=$1`, [cal.player_id])
    .catch(e => { if (e.code !== '42703') throw e; });

  await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
  await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
  const ozet = Object.entries(verilen).map(([u, n]) => `${n} ${u}`).join(', ');
  { const isAd = tip === 'kesim' ? 'Kesim bitti'
              : tip === 'sut' ? 'Sağım bitti'
              : tip === 'kirpma' ? 'Kırpma bitti'
              : tip === 'yumurta' ? 'Yumurta toplandı' : 'Ağıl işi tamamlandı';
    const hayvanAd = { tavuk: 'Tavuk', koyun: 'Koyun', inek: 'İnek', dana: 'Dana' }[tur] || tur;
    await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem',
      baslik: isAd, mesaj: `${hayvanAd}: ${ozet || 'sonuç yok'} · envanterine eklendi` }); }
  return `${tip} (${tur}) → ${ozet}`;
}

// --- DOĞA İŞİ ----------------------------------------------------------------
async function dogaBitir(c, cal) {
  const { rows: [yer] } = await c.query(
    `SELECT COALESCE(bulundugu_beylik, beylik_id) AS yer FROM players WHERE id=$1`,
    [cal.player_id]);
  let cikti, yan = null, yanAdet = 0;

  if (cal.tip === 'maden') {
    const { rows: [m] } = await c.query(
      `SELECT id, rezerv, rezerv_max, yan_urun, yan_oran FROM kaynaklar
        WHERE beylik_id=$1 AND tip='maden' AND urun_id=$2 FOR UPDATE`,
      [yer.yer, cal.urun_id]);
    const enAz = sayi(duz(await ayar(c, 'maden_verim_min', 3)));
    const enCok = sayi(duz(await ayar(c, 'maden_verim_max', 12)));
    const oran = m ? Math.max(0, Math.min(100, (Number(m.rezerv) / (Number(m.rezerv_max) || 1)) * 100)) : 0;
    const alt = Math.round(enAz + (enCok - enAz) * (oran / 100) * 0.4);
    const ust = Math.round(enAz + (enCok - enAz) * (oran / 100));
    cikti = Math.max(enAz, alt + Math.floor(Math.random() * Math.max(1, ust - alt + 1)));
    if (m) {
      const cekimOran = sayi(duz(await ayar(c, 'maden_tukenme_orani', 15)));
      const cekim = Math.min(Number(m.rezerv),
        Math.max(1, Math.round(Number(m.rezerv_max) * cekimOran / 100)));
      await c.query(`UPDATE kaynaklar SET rezerv = GREATEST(0, rezerv - $2),
                            tukendi = (rezerv - $2 <= 0) WHERE id=$1`, [m.id, cekim]);
      const yanOran = Number(m.yan_oran || 0) || sayi(duz(await ayar(c, 'maden_yan_urun_oran', 3)));
      if (m.yan_urun && yanOran > 0 && Math.floor(Math.random() * yanOran) === 0) {
        yan = m.yan_urun; yanAdet = Math.max(1, Math.round(cikti / 3));
      }
    }
    await inv.beylikEkle(c, yer.yer, cal.urun_id, cikti);
    if (yan && yanAdet) await inv.beylikEkle(c, yer.yer, yan, yanAdet);
  } else if (cal.tip === 'odun') {
    // Odun isi yalnizca odun verir. Yan urun yoktur.
    cikti = Math.max(1, sayi(duz(await ayar(c, 'odun_cikti', 5))));
    await inv.ekle(c, cal.player_id, 'odun', cikti);
  } else {
    const sandalli = cal.tip === 'balik_sandal';
    const enAz = sayi(duz(await ayar(c, sandalli ? 'balik_sandal_min' : 'balik_olta_min',
      sandalli ? 4 : 1)));
    const enCok = sayi(duz(await ayar(c, sandalli ? 'balik_sandal_max' : 'balik_olta_max',
      sandalli ? 5 : 2)));
    // Balık rezervi: miktar rezerve göre düşer, rezervden pay çekilir
    const { rows: [bk] } = await c.query(
      `SELECT id, rezerv, rezerv_max FROM kaynaklar
        WHERE beylik_id=$1 AND tip='balik' FOR UPDATE`,
      [yer.yer]).catch(e => { if (e.code !== '42703') throw e; return { rows: [] }; });
    let ustSinir = enCok;
    if (bk && Number(bk.rezerv_max || 0) > 0) {
      const oran = Math.max(0, Math.min(100,
        (Number(bk.rezerv) / Number(bk.rezerv_max)) * 100));
      const carpan = oran >= 60 ? 1 : oran >= 25 ? 0.75 : 0.5;
      ustSinir = Math.max(enAz, Math.round(enCok * carpan));
      const cekimOran = sayi(duz(await ayar(c, 'balik_tukenme_orani', 10)));
      const cekim = Math.min(Number(bk.rezerv),
        Math.max(1, Math.round(Number(bk.rezerv_max) * cekimOran / 100)));
      await c.query(`UPDATE kaynaklar SET rezerv = GREATEST(0, rezerv - $2),
                            tukendi = (rezerv - $2 <= 0) WHERE id=$1`, [bk.id, cekim]);
    }
    cikti = enAz + Math.floor(Math.random() * Math.max(1, ustSinir - enAz + 1));
    await inv.ekle(c, cal.player_id, 'balik', cikti);
  }

  await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
  await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
  { const sandalli = cal.tip === 'balik_sandal';
    const isAd = cal.tip === 'odun' ? 'Odun kesme bitti'
               : cal.tip === 'maden' ? 'Maden çıkarma bitti'
               : sandalli ? 'Balık tutma bitti (kayıkla)'
               : 'Balık tutma bitti (oltayla)';
    const { rows: [kal] } = await c.query(
      `SELECT ad, simge FROM items WHERE id=$1`, [cal.urun_id]).catch(() => ({ rows: [] }));
    const kalemAd = kal ? `${kal.simge || ''} ${kal.ad}`.trim() : cal.urun_id;
    const nereye = cal.tip === 'maden' ? 'beylik deposuna' : 'envanterine';
    const yanYazi = yanAdet ? ` Ayrıca ${yanAdet} ${yan} çıktı.` : '';
    await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: isAd,
      mesaj: `${cikti} adet ${kalemAd} ${nereye} eklendi.${yanYazi}` }); }
  return `${cal.tip} → ${cikti} ${cal.urun_id}`;
}

// --- TARLA -------------------------------------------------------------------
async function tarlaBitir(c, cal) {
  // Tarla numarasi arac_id'de tutulur (urun_id urun kataloguna baglidir)
  const tarlaNo = Number(cal.arac_id || cal.urun_id);
  const { rows: [t] } = await c.query(
    `SELECT * FROM tarlalar WHERE id=$1 FOR UPDATE`, [tarlaNo]);
  if (!t) return 'tarla bulunamadı';

  // Ekme suresi doldu: tarla artik 'ekili' ve olgunlasma sayaci baslar
  if (t.asama === 'ekiliyor') {
    await c.query(`UPDATE tarlalar SET asama='ekili' WHERE id=$1`, [t.id])
      .catch(e => { if (e.code !== '42703') throw e; });
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
    await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'Ekim tamamlandı',
      mesaj: `${t.urun} ekildi · olgunlaşma ${new Date(t.olgun_beklenen).toLocaleString('tr-TR')}` });
    return `ekim bitti → ekili`;
  }

  // Bicme suresi doldu: urun envantere duser, tarla bosa doner
  if (t.asama === 'biciliyor') {
    // Ekme suresi doldu: tarla 'ekili' olur, olgunlasma sayaci baslar
  if (t.asama === 'ekiliyor') {
    await c.query(`UPDATE tarlalar SET asama='ekili' WHERE id=$1`, [t.id])
      .catch(e => { if (e.code !== '42703') throw e; });
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
    await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'Ekim tamamlandi',
      mesaj: `${t.urun} ekildi` });
    return 'ekim bitti -> ekili';
  }

  // Bicme suresi doldu: urun envantere duser, tarla bosa doner
  if (t.asama === 'biciliyor') {
    const olcek2 = await gucOlcek(c, cal.player_id);
    const mn = sayi(duz(await ayar(c, 'verim_min', 6)));
    const mx = sayi(duz(await ayar(c, 'verim_max', 10)));
    const n2 = Math.max(1, Math.round((mn + Math.random() * (mx - mn)) * olcek2));
    await inv.ekle(c, cal.player_id, t.urun, n2);
    await c.query(`UPDATE tarlalar SET asama='toplandi', hasat_beklenen=now() WHERE id=$1`, [t.id])
      .catch(e => { if (e.code !== '42703') throw e; });
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
    await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'Hasat bitti',
      mesaj: `${n2} adet ${t.urun} envanterine eklendi` });
    return 'hasat bitti -> ' + n2;
  }

  const olcek = await gucOlcek(c, cal.player_id);
    const min = sayi(duz(await ayar(c, 'verim_min', 6)));
    const max = sayi(duz(await ayar(c, 'verim_max', 10)));
    const n = Math.max(1, Math.round((min + Math.random() * (max - min)) * olcek));
    await inv.ekle(c, cal.player_id, t.urun, n);
    await c.query(
      `UPDATE tarlalar SET asama='toplandi', hasat_beklenen=now(), kilitli=FALSE WHERE id=$1`, [t.id])
      .catch(e => { if (e.code !== '42703') throw e; });
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
    await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'Hasat bitti',
      mesaj: `${n} adet ${t.urun} envanterine eklendi` });
    return `hasat bitti → ${n} ${t.urun}`;
  }

  const olcek = await gucOlcek(c, cal.player_id);
  const min = sayi(duz(await ayar(c, 'verim_min', 6)));
  const max = sayi(duz(await ayar(c, 'verim_max', 10)));
  const n = Math.max(1, Math.round((min + Math.random() * (max - min)) * olcek));
  await inv.ekle(c, cal.player_id, t.urun, n);
  await c.query(
    `UPDATE tarlalar SET asama='toplandi', hasat_beklenen=now(), kilitli=FALSE WHERE id=$1`, [t.id])
    .catch(e => { if (e.code !== '42703') throw e; });
  await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
  await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);
  await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'Tarla işi tamamlandı',
    mesaj: `${n} ${t.urun} envanterine girdi` });
  return `tarla → ${n} ${t.urun}`;
}

// --- İŞ İLANI ÇALIŞMASI ------------------------------------------------------
async function ilanBitir(c, cal) {
  const { rows: [i] } = await c.query(
    `SELECT * FROM ilanlar WHERE id=$1 FOR UPDATE`, [cal.ilan_id]);
  if (!i) return 'ilan bulunamadı';
  const beylikId = i.beylik_id;
  // SUR İŞ İLANI: madencilik sayılmaz, kendi yolu vardır.
  const surIlani = String(i.is_turu || '') === 'sur' || String(i.tip) === 'sur';
  const beylikIlani = !surIlani && (i.tip === 'odun' || i.tip === 'maden');

  if (beylikIlani) {
    // Ödünç aracı beyliğe geri al
    if (cal.arac_id) {
      await inv.dus(c, cal.player_id, cal.arac_id, 1).catch(() => {});
      await inv.beylikEkle(c, beylikId, cal.arac_id, 1);
    }
    const anahtar = i.tip === 'odun' ? 'odun_cikti' : 'maden_cikti';
    let cikti = Math.max(1, sayi(duz(await ayar(c, anahtar, i.tip === 'odun' ? 5 : 2))));
    let yan = null, yanAdet = 0;

    if (i.tip === 'maden') {
      const { rows: [m] } = await c.query(
        `SELECT id, rezerv, rezerv_max, yan_urun, yan_oran FROM kaynaklar
          WHERE beylik_id=$1 AND tip='maden' AND urun_id=$2 FOR UPDATE`, [beylikId, i.urun_id]);
      if (m) {
        const enAz = sayi(duz(await ayar(c, 'maden_verim_min', 3)));
        const enCok = sayi(duz(await ayar(c, 'maden_verim_max', 12)));
        const oran = Math.max(0, Math.min(100, (Number(m.rezerv) / (Number(m.rezerv_max) || 1)) * 100));
        const alt = Math.round(enAz + (enCok - enAz) * (oran / 100) * 0.4);
        const ust = Math.round(enAz + (enCok - enAz) * (oran / 100));
        cikti = Math.max(enAz, alt + Math.floor(Math.random() * Math.max(1, ust - alt + 1)));
        const cekimOran = sayi(duz(await ayar(c, 'maden_tukenme_orani', 15)));
        const cekim = Math.min(Number(m.rezerv),
          Math.max(1, Math.round(Number(m.rezerv_max) * cekimOran / 100)));
        await c.query(`UPDATE kaynaklar SET rezerv = GREATEST(0, rezerv - $2),
                              tukendi = (rezerv - $2 <= 0) WHERE id=$1`, [m.id, cekim]);
        const yanOran = Number(m.yan_oran || 0) || sayi(duz(await ayar(c, 'maden_yan_urun_oran', 3)));
        if (m.yan_urun && yanOran > 0 && Math.floor(Math.random() * yanOran) === 0) {
          yan = m.yan_urun; yanAdet = Math.max(1, Math.round(cikti / 3));
        }
      }
    }
    await inv.beylikEkle(c, beylikId, i.urun_id, cikti);
    if (yan && yanAdet) await inv.beylikEkle(c, beylikId, yan, yanAdet);

    // Ücret: beylik kasasından işçiye
    if (i.ucret > 0) {
      const { rows: [b] } = await c.query(
        `SELECT hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [beylikId]);
      if (Number(b.hazine) >= i.ucret) {
        await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [i.ucret, beylikId]);
        await c.query(`UPDATE players SET akce = akce + $1 WHERE id=$2`, [i.ucret, cal.player_id]);
      }
    }
  } else {
    // Tarla/ağıl ilanı: ilan sahibinin çadırından malzeme kullanıldı, ücreti o öder
    if (i.ucret > 0 && i.veren_id) {
      const { rows: [v] } = await c.query(
        `SELECT akce FROM players WHERE id=$1 FOR UPDATE`, [i.veren_id]);
      if (Number(v.akce) >= i.ucret) {
        await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [i.ucret, i.veren_id]);
        await c.query(`UPDATE players SET akce = akce + $1 WHERE id=$2`, [i.ucret, cal.player_id]);
      }
    }
    if (i.tarla_id) await c.query(`UPDATE tarlalar SET kilitli=FALSE WHERE id=$1`, [i.tarla_id])
      .catch(e => { if (e.code !== '42703') throw e; });
    if (i.agil_id) await c.query(`UPDATE agillar SET kilitli=FALSE WHERE id=$1`, [i.agil_id])
      .catch(e => { if (e.code !== '42703') throw e; });
  }

  await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
  await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [cal.player_id]);

  // SUR İŞ İLANI: her işçi 50 taş harcar, 10 işçi dolunca sur tamamlanır.
  if (String(i.is_turu || '') === 'sur' || String(i.tip) === 'sur') {
    const TAS_ISCI = sayi(duz(await ayar(c, 'sur_tas_isci', 50)));
    const ISCI = sayi(duz(await ayar(c, 'sur_iscileri', 10)));
    const SAVUNMA_EK = sayi(duz(await ayar(c, 'sur_savunma', 100)));

    // 50 taş beylik deposundan düşülür
    await inv.beylikDus(c, beylikId, 'tas', TAS_ISCI);

    // Sayaç: kaç işçi tamamladı
    const { rows: [sayac] } = await c.query(
      `SELECT COUNT(*) AS n FROM calismalar WHERE ilan_id=$1 AND bitti=TRUE`, [i.id]);
    const tamam = Number(sayac.n);

    // DİKKAT: 'dolu' alanı işçi İLANA GİRERKEN artırılır. Burada tekrar
    // artırmak çift saymaya yol açıyordu. Sur ilanında yalnızca
    // tamamlanma sayacı ve ilanın açık/kapalı durumu güncellenir.
    await c.query(
      `UPDATE ilanlar SET aktif = ($1 < kontenjan) WHERE id=$2`, [tamam, i.id]);

    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Sur işçisi çalıştı',
      mesaj: `${tamam}/${ISCI} işçi tamam · ${TAS_ISCI} taş harcandı` });

    if (tamam >= ISCI) {
      await c.query(`UPDATE beyliks SET sur = COALESCE(sur,0) + $2 WHERE id=$1`,
        [beylikId, SAVUNMA_EK]);
      await c.query(`UPDATE ilanlar SET aktif=FALSE WHERE id=$1`, [i.id]);
      await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Sur tamamlandı',
        mesaj: `${ISCI} işçi suru bitirdi · şehir savunması +${SAVUNMA_EK}` });
      const { rows: uyeler } = await c.query(
        `SELECT id FROM players WHERE beylik_id=$1`, [beylikId]);
      for (const u of uyeler) {
        await bildirim.ekle(c, { playerId: u.id, tur: 'islem',
          baslik: 'Beyliğin suru tamamlandı',
          mesaj: `${ISCI} işçi suru bitirdi · şehir savunması +${SAVUNMA_EK}` })
          .catch(() => {});
      }
      return `sur tamamlandı → +${SAVUNMA_EK} savunma`;
    }
    return `sur işçisi ${tamam}/${ISCI} · ${TAS_ISCI} taş`;
  }

  // 'dolu' YALNIZCA işe girişte artar. Burada tekrar artırmak çift
  // saymaya yol açıyordu; kaldırıldı.
  await bildirim.ekle(c, { playerId: cal.player_id, tur: 'islem', baslik: 'İş tamamlandı',
    mesaj: `${i.tip} işi bitti, ${i.ucret} akçe ödendi` });
  return `ilan ${i.id} → ${i.ucret} akçe`;
}

// Yolculuğu bitmiş oyuncuları hedef beyliğe geçir.
// Oyuncu "Varış" düğmesine basmasa da konum değişir; han ücreti burada kesilir.
async function seyahatBitir(pool) {
  const c = await pool.connect();
  const rapor = [];
  try {
    const { rows: yolcular } = await c.query(
      `SELECT p.id, p.username, p.seyahat_hedef, p.akce, p.bulundugu_beylik,
              b.ad AS hedef_ad
         FROM players p JOIN beyliks b ON b.id = p.seyahat_hedef
        WHERE p.seyahat_bitis IS NOT NULL AND p.seyahat_bitis <= now()
        LIMIT 50`);
    for (const y of yolcular) {
      const hedef = Number(y.seyahat_hedef);
      try {
        if (Number(y.bulundugu_beylik) === hedef) {
          await c.query(
            `UPDATE players SET seyahat_bitis=NULL, seyahat_hedef=NULL,
                    busy_until=NULL, busy_reason=NULL WHERE id=$1`, [y.id]);
          continue;
        }

        await c.query('BEGIN');
        // Kendi konutu varsa ucret yok; yoksa han ucreti kesilir
        const konut = await c.query(
          `SELECT 1 FROM konutlar WHERE player_id=$1 AND beylik_id=$2`, [y.id, hedef])
          .catch(() => ({ rowCount: 0 }));
        let ucret = 0;
        if (!konut.rowCount) {
          ucret = sayi(duz(await ayar(c, 'han_ucret', 2)));
          if (ucret > 0) {
            if (Number(y.akce) < ucret) ucret = 0;   // akce yetmezse ucret alinmaz
            else await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [ucret, y.id]);
          }
          await c.query(
            `INSERT INTO konaklamalar (player_id, beylik_id, ucret) VALUES ($1,$2,$3)`,
            [y.id, hedef, ucret]).catch(() => {});
        }

        // KONUM GUNCELLEMESI: islemin en kritik adimi.
        // Kuyruk ve bildirim sonra gelir; biri patlarsa konum geri alinmaz.
        await c.query(
          `UPDATE players SET bulundugu_beylik=$2, seyahat_bitis=NULL, seyahat_hedef=NULL,
                  busy_until=NULL, busy_reason=NULL
            WHERE id=$1`, [y.id, hedef]);
        await c.query('COMMIT');

        // Konum yazildi; bundan sonrasi ayri islemler ve hatalari varisi etkilemez.
        try {
          await seyahat.kuyrukGonder(c, y.id);
        } catch (e) {
          console.error('Kuyruk gonderilemedi (player ' + y.id + '):', e.message);
        }
        try {
          await bildirim.ekle(c, { playerId: y.id, tur: 'islem',
            baslik: 'Yolculuk tamamlandı',
            mesaj: `${y.hedef_ad} beyliğine vardın${ucret ? ` · han ücreti ${ucret} akçe` : ''}` });
        } catch (e) {
          console.error('Varış bildirimi gonderilemedi (player ' + y.id + '):', e.message);
        }
        rapor.push({ oyuncu: y.username, hedef: y.hedef_ad, ucret });
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        console.error('Otomatik varış hatası (player ' + y.id + '):', e.message);
      }
    }
    return { islenen: rapor.length, rapor };
  } finally { c.release(); }
}


// Tarla: ekme ve bicme sureleri dolan tarlalari kendiliginden ilerletir.
// Is kaydi acmaz; tarlanin kendi alanlarini kullanir.
async function tarlaAsamalari(pool) {
  const c = await pool.connect();
  const rapor = [];
  try {
    const { rows } = await c.query(
      `SELECT id, player_id, urun, asama, olgun_beklenen, hasat_beklenen
         FROM tarlalar
        WHERE (asama='ekiliyor'  AND olgun_beklenen <= now())
           OR (asama='biciliyor' AND hasat_beklenen <= now())
        LIMIT 100`);
    for (const t of rows) {
      await c.query('BEGIN');
      try {
        if (t.asama === 'ekiliyor') {
          await c.query(`UPDATE tarlalar SET asama='ekili' WHERE id=$1`, [t.id]);
          await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [t.player_id]);
          await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
            baslik: 'Ekim tamamlandi', mesaj: `${t.urun} ekildi` });
          rapor.push('ekim ' + t.id);
        } else {
          const olcek = await gucOlcek(c, t.player_id);
          const mn = sayi(duz(await ayar(c, 'verim_min', 6)));
          const mx = sayi(duz(await ayar(c, 'verim_max', 10)));
          const n2 = Math.max(1, Math.round((mn + Math.random() * (mx - mn)) * olcek));
          await inv.ekle(c, t.player_id, t.urun, n2);
          await c.query(`UPDATE tarlalar SET asama='toplandi', hasat_beklenen=now() WHERE id=$1`, [t.id]);
          await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [t.player_id]);
          await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
            baslik: 'Hasat bitti', mesaj: `${n2} adet ${t.urun} envanterine eklendi` });
          rapor.push('hasat ' + t.id + ' -> ' + n2);
        }
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        console.error('Tarla asama hatasi (' + t.id + '):', e.message);
      }
    }
    return { islenen: rapor.length, rapor };
  } finally { c.release(); }
}

// --- DÖNGÜ: süresi dolmuş her işi işle --------------------------------------
async function calistir(pool) {
  const c = await pool.connect();
  const rapor = [];
  try {
    const { rows: isler } = await c.query(
      `SELECT * FROM calismalar
        WHERE bitti=FALSE AND teslim=FALSE AND bitis <= now()
        ORDER BY bitis LIMIT 100`);
    for (const cal of isler) {
      try {
        await c.query('BEGIN');
        let sonuc;
        if (String(cal.tip).startsWith('uretim:')) sonuc = await uretimBitir(c, cal);
        else if (cal.ilan_id) sonuc = await ilanBitir(c, cal);
        else if (String(cal.tip).startsWith('tarla')) sonuc = await tarlaBitir(c, cal);
        // Balık işi 'balik', 'balik_olta' ya da 'balik_sandal' olabilir:
        // hepsi doğa işine gider, ağıl işine değil.
        else if (['balik', 'balik_olta', 'balik_sandal', 'odun', 'maden'].includes(cal.tip))
          sonuc = await dogaBitir(c, cal);
        else if (String(cal.tip).includes('_')) sonuc = await agilBitir(c, cal);
        else sonuc = 'bilinmeyen iş';
        await c.query('COMMIT');
        rapor.push({ calisma: cal.id, tip: cal.tip, sonuc });
      } catch (e) {
        await c.query('ROLLBACK');
        console.error(`Otomatik bitirme hatası (calisma ${cal.id}, ${cal.tip}):`, e.message);
      }
    }
    return { islenen: rapor.length, rapor };
  } finally { c.release(); }
}


// Tarla: ekme ve bicme sureleri dolan tarlalari kendiliginden ilerletir.
// Is kaydi acmaz; tarlanin kendi alanlarini kullanir.
async function tarlaAsamalari(pool) {
  const c = await pool.connect();
  const rapor = [];
  try {
    const { rows } = await c.query(
      `SELECT id, player_id, urun, asama, olgun_beklenen, hasat_beklenen
         FROM tarlalar
        WHERE (asama='ekiliyor'  AND olgun_beklenen <= now() + interval '10 minutes')
           OR (asama='biciliyor' AND hasat_beklenen <= now())
        LIMIT 100`);
    for (const t of rows) {
      await c.query('BEGIN');
      try {
        if (t.asama === 'ekiliyor' && new Date(t.olgun_beklenen) <= new Date()) {
          // Ekim suresi doldu: asil olgunlasma bitisi de bu alanda tutuluyor
          await c.query(`UPDATE tarlalar SET asama='ekili' WHERE id=$1`, [t.id]);
          await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [t.player_id]);
          await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
            baslik: 'Ekim tamamlandi', mesaj: `${t.urun} ekildi` });
          rapor.push('ekim ' + t.id);
        } else if (t.asama === 'biciliyor') {
          const olcek = await gucOlcek(c, t.player_id);
          const mn = sayi(duz(await ayar(c, 'verim_min', 6)));
          const mx = sayi(duz(await ayar(c, 'verim_max', 10)));
          const n2 = Math.max(1, Math.round((mn + Math.random() * (mx - mn)) * olcek));
          // Hasat urunu CADIRA gider (depo), envantere degil
          await c.query(
            `INSERT INTO depo (player_id, item_id, adet, beylik_id)
             SELECT $1, $2, $3, p.beylik_id FROM players p WHERE p.id=$1
             ON CONFLICT (player_id, item_id) DO UPDATE SET adet = depo.adet + $3`,
            [t.player_id, t.urun, n2]).catch(async () => {
              await c.query(
                `INSERT INTO depo (player_id, item_id, adet) VALUES ($1,$2,$3)`,
                [t.player_id, t.urun, n2]).catch(() => {});
            });
          await c.query(
            `UPDATE tarlalar SET asama='toplandi', hasat_beklenen=now() WHERE id=$1`, [t.id]);
          await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [t.player_id]);
          await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
            baslik: 'Hasat bitti', mesaj: `${n2} adet ${t.urun} cadira eklendi` });
          rapor.push('hasat ' + t.id + ' -> ' + n2);
        }
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        console.error('Tarla asama hatasi (' + t.id + '):', e.message);
      }
    }
    return { islenen: rapor.length, rapor };
  } finally { c.release(); }
}

function baslat(pool) {
  const ARALIK = 3 * 1000;   // her 3 saniyede bir bak
  let calisiyor = false;
  const dene = async () => {
    if (calisiyor) return;   // üst üste binmesin
    calisiyor = true;
    try {
      const r = await calistir(pool);
      if (r.islenen)
        console.log('Otomatik teslim: ' + r.rapor.map(x => `${x.tip} (${x.sonuc})`).join(' | '));
      const ta = await tarlaAsamalari(pool);
      if (ta.islenen)
        console.log('Tarla aşaması: ' + ta.rapor.join(' | '));
      const ta = await tarlaAsamalari(pool);
      if (ta.islenen) console.log('Tarla asaması: ' + ta.rapor.join(' | '));
      const s = await seyahatBitir(pool);
      if (s.islenen)
        console.log('Otomatik varış: ' + s.rapor.map(x => `${x.oyuncu} → ${x.hedef}`).join(' | '));
      // 24 saatten eski yol sohbeti mesajlarini sil
      const t = await seyahat.sohbetTemizle(pool);
      if (t.silinen) console.log('Yol sohbeti temizlendi: ' + t.silinen + ' mesaj');
    } catch (e) {
      console.error('Otomatik teslim hatası:', e.message);
    } finally { calisiyor = false; }
  };
  setInterval(dene, ARALIK);
  dene();
  console.log('Otomatik teslim döngüsü kuruldu (3 saniyede bir).');
}

module.exports = { baslat, calistir, seyahatBitir, tarlaAsamalari };
