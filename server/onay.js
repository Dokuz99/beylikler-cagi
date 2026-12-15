// BEYLİKLER ÇAĞI - Divan görev yetkileri ve bey onayı
// Görevli bir işlem yaptığında doğrudan uygulanmaz; beyin onayına düşer.
// Bey onaylayınca işlem tamamlanır, reddederse hiçbir şey değişmez.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Görevler ve adları
const GOREV_AD = {
  bey: 'Bey', sancakbeyi: 'Sancakbeyi', kadi: 'Kadı',
  beylerbeyi: 'Beylerbeyi', defterdar: 'Defterdar'
};

// Hangi görev hangi işlemi yapabilir (schema_v58 ile aynı).
// Bey hiçbir işlemi doğrudan yapmaz: yalnızca gelen talebe onay ya da red verir.
const YETKI = {
  defterdar:  ['vergi', 'fiyat'],
  sancakbeyi: ['savas', 'nobet'],
  kadi:       ['hukuk'],
  beylerbeyi: ['ilan']
};

const ISLEM_AD = {
  vergi: 'Vergi oranı', fiyat: 'Fiyat (tarla, ağıl, hayvan)', ilan: 'Beylik ilanı',
  savas: 'Savaş kararı', nobet: 'Nöbetçi ilanı', hukuk: 'Hukuk / şikayet'
};

// Oyuncunun bu beyliğe ait görevi (Bey ise 'bey' döner)
async function gorevi(c, beylikId, playerId) {
  const { rows: [t] } = await c.query(
    `SELECT player_id FROM taht WHERE beylik_id=$1`, [beylikId])
    .catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
  if (t && Number(t.player_id) === Number(playerId)) return 'bey';

  const { rows: [o] } = await c.query(
    `SELECT gorev FROM offices WHERE beylik_id=$1 AND player_id=$2 AND aktif=TRUE
      ORDER BY id DESC LIMIT 1`, [beylikId, playerId])
    .catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
  return o ? o.gorev : null;
}

// Bu oyuncu bu işlemi yapmaya yetkili mi?
async function yetkili(c, beylikId, playerId, islem) {
  const g = await gorevi(c, beylikId, playerId);
  if (!g) return { yetkili: false, gorev: null, bey: false };
  return { yetkili: (YETKI[g] || []).includes(islem), gorev: g, bey: g === 'bey' };
}

// Onay bekleyen işlemleri listele (bey için bekleyenler, görevli için kendi işlemleri)
async function bekleyenler(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const g = await gorevi(c, p.beylik_id, playerId);

    const { rows } = await c.query(
      `SELECT o.id, o.islem, o.veri, o.durum, o.at,
              pl.username AS isteyen_ad, o.isteyen
         FROM beylik_onay o JOIN players pl ON pl.id = o.isteyen
        WHERE o.beylik_id=$1 AND o.durum='bekliyor'
        ORDER BY o.at DESC`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    // Bey hepsini görür; görevli yalnızca kendi işlemlerini
    const liste = g === 'bey' ? rows : rows.filter(r => Number(r.isteyen) === Number(playerId));
    return {
      gorev: g, gorevAd: g ? GOREV_AD[g] : null,
      yetkiler: g ? (YETKI[g] || []) : [],
      bekleyen: liste.map(r => ({ ...r, islemAd: ISLEM_AD[r.islem] || r.islem }))
    };
  } finally { c.release(); }
}

// İşlem isteği: bey ise doğrudan uygulanır, görevli ise onaya düşer
async function istek(pool, playerId, islem, veri) {
  islem = String(islem || '');
  if (!ISLEM_AD[islem]) throw new Error('Geçersiz işlem');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const y = await yetkili(c, p.beylik_id, playerId, islem);
    if (!y.yetkili)
      throw new Error(`Bu işlemi yapmaya yetkin yok (${y.gorev ? GOREV_AD[y.gorev] : 'görevsiz'})`);

    // Bey kendi adına işlem yapmaz; yalnızca gelen taleplere karar verir.
    if (y.bey)
      throw new Error('Bey işlem yapmaz; divanın önerilerini onaylar ya da reddeder');

    // Görevli: öneri beyin onayına düşer
    const { rows: [o] } = await c.query(
      `INSERT INTO beylik_onay (beylik_id, islem, veri, isteyen)
       VALUES ($1,$2,$3::jsonb,$4) RETURNING id`,
      [p.beylik_id, islem, JSON.stringify(veri || {}), playerId]);

    // Beye bildirim
    const { rows: [t] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
    if (t && t.player_id) {
      await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
        baslik: 'Onay bekleyen işlem',
        mesaj: `${p.username} (${GOREV_AD[y.gorev]}) ${ISLEM_AD[islem]} değişikliği önerdi` });
    }
    // Beyliğe de duyuru
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Onay bekliyor',
      mesaj: `${ISLEM_AD[islem]} için ${p.username} öneri sundu` });

    return { onayBekliyor: true, onayId: o.id };
  });
}

// Onayla ya da reddet (yalnızca bey)
async function karar(pool, playerId, onayId, kabul) {
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const g = await gorevi(c, p.beylik_id, playerId);
    if (g !== 'bey') throw new Error('Bu kararı yalnızca bey verir');

    const { rows: [o] } = await c.query(
      `SELECT * FROM beylik_onay WHERE id=$1 AND beylik_id=$2 FOR UPDATE`,
      [Number(onayId), p.beylik_id]);
    if (!o) throw new Error('İşlem bulunamadı');
    if (o.durum !== 'bekliyor') throw new Error('Bu işlem zaten sonuçlandı');

    if (!kabul) {
      await c.query(
        `UPDATE beylik_onay SET durum='reddedildi', karar_at=now() WHERE id=$1`, [o.id]);
      await bildirim.ekle(c, { playerId: o.isteyen, tur: 'islem',
        baslik: 'Önerin reddedildi',
        mesaj: `${ISLEM_AD[o.islem] || o.islem} önerisi bey tarafından reddedildi` });
      return { reddedildi: true };
    }

    const sonuc = await uygula(c, p.beylik_id, o.islem, o.veri || {});
    await c.query(
      `UPDATE beylik_onay SET durum='onaylandi', karar_at=now() WHERE id=$1`, [o.id]);
    await bildirim.ekle(c, { playerId: o.isteyen, tur: 'islem',
      baslik: 'Önerin onaylandı',
      mesaj: `${ISLEM_AD[o.islem] || o.islem}: ${sonuc.ozet}` });
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'İşlem onaylandı', mesaj: `${ISLEM_AD[o.islem] || o.islem}: ${sonuc.ozet}` });
    return { onaylandi: true, ozet: sonuc.ozet };
  });
}

// İşlemin gerçek uygulaması: yetkili onay verdiğinde burası çalışır
async function uygula(c, beylikId, islem, veri) {
  if (islem === 'vergi') {
    const oran = Number(veri.oran);
    if (!Number.isInteger(oran) || oran < 0 || oran > 100)
      throw new Error('Vergi oranı 0-100 arasında olmalı');
    await c.query(`UPDATE beyliks SET vergi_oran=$1 WHERE id=$2`, [oran, beylikId]);
    return { ozet: `vergi %${oran}` };
  }

  if (islem === 'fiyat') {
    const alan = String(veri.alan || '');
    const v = Number(veri.deger);
    const izinli = ['tarla_fiyat', 'agil_fiyat', 'tavuk', 'koyun', 'inek', 'dana'];
    if (!izinli.includes(alan)) throw new Error('Geçersiz fiyat alanı');
    if (!Number.isInteger(v) || v < 1 || v > 5000)
      throw new Error('Fiyat 1-5000 arasında olmalı');
    if (alan === 'tarla_fiyat' || alan === 'agil_fiyat') {
      await c.query(`UPDATE beyliks SET ${alan}=$1 WHERE id=$2`, [v, beylikId]);
    } else {
      await c.query(
        `UPDATE beyliks SET fiyatlar = jsonb_set(fiyatlar, ARRAY[$1], to_jsonb($2::int))
          WHERE id=$3`, [alan, v, beylikId]);
    }
    return { ozet: `${alan} = ${v} akçe` };
  }

  if (islem === 'savas') {
    // Sancakbeyi savaş başlatır ya da asker toplama çağrısı yapar
    const tur = String(veri.tur || 'toplama');
    if (tur === 'baslat') {
      await c.query(`UPDATE beyliks SET savas=TRUE WHERE id=$1`, [beylikId]);
      await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Savaş başladı',
        mesaj: 'Sancakbeyi savaş ilan etti' });
      return { ozet: 'savaş açıldı' };
    }
    if (tur === 'bitir') {
      await c.query(`UPDATE beyliks SET savas=FALSE WHERE id=$1`, [beylikId]);
      return { ozet: 'savaş sona erdi' };
    }
    // Asker toplama çağrısı: beyliğe duyuru
    const adet = Math.max(1, Number(veri.adet || 10));
    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Asker toplama çağrısı',
      mesaj: `Sancakbeyi ${adet} asker istiyor` });
    return { ozet: `${adet} asker için çağrı yapıldı` };
  }

  if (islem === 'nobet') {
    // Nöbetçi asker ilanı: 1 gün sürer, 20 akçe, 3-5 kişi
    const ucret = sayi(duz(await ayar(c, 'nobet_ucret', 20)));
    const enAz = sayi(duz(await ayar(c, 'nobet_min', 3)));
    const enCok = sayi(duz(await ayar(c, 'nobet_max', 5)));
    const gun = sayi(duz(await ayar(c, 'nobet_gun', 1)));
    let kisi = Number(veri.kisi || enAz);
    if (!Number.isInteger(kisi) || kisi < enAz || kisi > enCok)
      throw new Error(`Nöbetçi sayısı ${enAz}-${enCok} arasında olmalı`);

    const { rows: [b] } = await c.query(
      `SELECT hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [beylikId]);
    const toplam = ucret * kisi;
    if (Number(b.hazine) < toplam)
      throw new Error(`Beyliğin kasasında ${b.hazine} akçe var, ${toplam} gerekiyor`);

    // Nöbetçi ilanı: beylik ilanıdır (veren_id boş kalır, listede 🏛️ Beylik görünür)
    let i;
    try {
      const r = await c.query(
        `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan,
                              veren_id, is_turu, aktif)
         VALUES ($1,'nobet','kereste','bicak',$2,$3,NULL,'nobet',TRUE) RETURNING id`,
        [beylikId, ucret, kisi]);
      i = r.rows[0];
    } catch (e) {
      // Eski şemada tip kısıtı farklıdır: mevcut tiplerden biriyle aç
      const r = await c.query(
        `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan,
                              veren_id, is_turu, aktif)
         VALUES ($1,'maden','demir','kazma',$2,$3,NULL,'nobet',TRUE) RETURNING id`,
        [beylikId, ucret, kisi]);
      i = r.rows[0];
    }

    await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [toplam, beylikId]);
    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Nöbetçi ilanı',
      mesaj: `${kisi} nöbetçi · ${ucret} akçe · ${gun} gün` });
    return { ozet: `${kisi} nöbetçi ilanı (${toplam} akçe)` };
  }

  if (islem === 'hukuk') {
    // Kadı şikayetleri yanıtlar: karar kaydı tutulur
    const konu = String(veri.konu || '').slice(0, 120);
    const karar = String(veri.karar || '').slice(0, 300);
    if (!konu) throw new Error('Şikayet konusu gerekli');
    await c.query(
      `INSERT INTO hukuk (beylik_id, konu, karar) VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING`, [beylikId, konu, karar])
      .catch(e => { if (e.code !== '42P01') throw e; });
    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Kadı kararı',
      mesaj: `${konu}${karar ? ' → ' + karar : ''}` });
    return { ozet: `karar: ${konu}` };
  }

  if (islem === 'ilan') {
    const urunId = String(veri.urunId || '');
    const ucret = Number(veri.ucret || 0);
    const kontenjan = Number(veri.kontenjan || 1);
    const { rows: [b] } = await c.query(
      `SELECT id, ad, hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [beylikId]);
    const { rows: kaynak } = await c.query(
      `SELECT tip FROM kaynaklar WHERE beylik_id=$1 AND urun_id=$2`, [beylikId, urunId]);
    if (!kaynak.length) throw new Error('Bu ürün beyliğin kaynağı değil');
    const tip = kaynak[0].tip;
    const aracId = tip === 'odun' ? 'balta' : 'kazma';
    const toplam = ucret * kontenjan;
    if (Number(b.hazine) < toplam)
      throw new Error(`Beyliğin kasasında ${b.hazine} akçe var, ${toplam} gerekiyor`);
    const { rows: [a] } = await c.query(
      `SELECT qty FROM beylik_envanter WHERE beylik_id=$1 AND item_id=$2`, [b.id, aracId]);
    if (!a || Number(a.qty) < kontenjan)
      throw new Error(`Beyliğin elinde yeterli ${aracId} yok`);
    await c.query(
      `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan)
       VALUES ($1,$2,$3,$4,$5,$6)`, [b.id, tip, urunId, aracId, ucret, kontenjan]);
    return { ozet: `${urunId} ilanı (${ucret} akçe, ${kontenjan} kişi)` };
  }

  if (islem === 'envanter') {
    const itemId = String(veri.itemId || '');
    const adet = Number(veri.adet || 1);
    const fiyat = Number(veri.fiyat || 0);
    if (!itemId || !Number.isInteger(adet) || adet < 1)
      throw new Error('Geçersiz satış');
    if (!Number.isInteger(fiyat) || fiyat < 1) throw new Error('Geçersiz fiyat');
    await inv.beylikDus(c, beylikId, itemId, adet);
    await c.query(
      `INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
       VALUES ($1,'beylik',$2,$3,$4)`, [beylikId, itemId, fiyat, adet]);
    return { ozet: `${adet} ${itemId} pazara kondu (${fiyat} akçe)` };
  }

  throw new Error('Bilinmeyen işlem');
}

module.exports = { bekleyenler, istek, karar, uygula, gorevi, yetkili,
  YETKI, GOREV_AD, ISLEM_AD };
