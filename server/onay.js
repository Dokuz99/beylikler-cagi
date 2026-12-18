// BEYLİKLER ÇAĞI - Divan görev yetkileri ve bey onayı
// Görevli bir işlem yaptığında doğrudan uygulanmaz; beyin onayına düşer.
// Bey onaylayınca işlem tamamlanır, reddederse hiçbir şey değişmez.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Görevler ve adları
const GOREV_AD = {
  bey: 'Bey', kadi: 'Kadı',
  beylerbeyi: 'Beylerbeyi', defterdar: 'Defterdar'
  // Sancakbeyi görevi oyundan kaldırıldı; yetkileri beylerbeyine aktarıldı.
};

// Hangi görev hangi işlemi yapabilir (schema_v58 ile aynı).
// Bey hiçbir işlemi doğrudan yapmaz: yalnızca gelen talebe onay ya da red verir.
const YETKI = {
  bey:        ['gorev'],
  defterdar:  ['vergi', 'fiyat', 'envanter', 'ilan', 'surilan', 'merkezagil'],
  beylerbeyi: ['savas', 'nobet', 'sur'],
  kadi:       ['hukuk']
  // sancakbeyi görevi oyundan kaldırıldı: savaş, nöbet ve sur beylerbeyinde.
  // beylerbeyinin 'ilan' yetkisi defterdara aktarılmıştı.
};

const ISLEM_AD = {
  vergi: 'Vergi oranı', fiyat: 'Fiyat (tarla, ağıl, hayvan)', ilan: 'Beylik ilanı',
  savas: 'Savaş kararı', nobet: 'Nöbetçi ilanı', hukuk: 'Hukuk / şikayet',
  sur: 'Sur inşası',
  surilan: 'Sur iş ilanı',
  envanter: 'Beylik envanteri satışı',
  merkezagil: 'Merkez ağılı'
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
  // Yonetici her islemi yapar: gorev kaydi gerekmez
  const { rows: [adm] } = await c.query(
    `SELECT admin FROM players WHERE id=$1`, [playerId]).catch(() => ({ rows: [null] }));
  if (adm && adm.admin) return { yetkili: true, gorev: 'admin', bey: false, admin: true };

  const g = await gorevi(c, beylikId, playerId);
  if (!g) return { yetkili: false, gorev: null, bey: false };
  return { yetkili: (YETKI[g] || []).includes(islem), gorev: g, bey: g === 'bey' };
}

// Onay bekleyen işlemleri listele (bey için bekleyenler, görevli için kendi işlemleri)
// Beyin divan yonetimi: gorev atama ve kaldirma (yalnizca bey)
async function gorevAta(pool, playerId, hedefId, gorev) {
  gorev = String(gorev || '').trim();
  const izinli = ['', 'bey', 'kadi', 'beylerbeyi', 'defterdar'];
  if (!izinli.includes(gorev)) throw new Error('Geçersiz görev');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const g = await gorevi(c, p.beylik_id, playerId);
    if (g !== 'bey') throw new Error('Görev atamayı yalnızca bey yapar');

    const { rows: [h] } = await c.query(
      `SELECT id, username, beylik_id FROM players WHERE id=$1`, [Number(hedefId)]);
    if (!h) throw new Error('Oyuncu bulunamadı');
    if (Number(h.beylik_id) !== Number(p.beylik_id))
      throw new Error('Yalnızca kendi beyliğindeki oyuncuya görev verilir');

    await c.query(
      `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND player_id=$2`,
      [p.beylik_id, h.id]);
    if (gorev) {
      await c.query(
        `UPDATE offices SET aktif=FALSE WHERE beylik_id=$1 AND gorev=$2`,
        [p.beylik_id, gorev]);
      await c.query(
        `INSERT INTO offices (beylik_id, player_id, gorev, aktif)
         VALUES ($1,$2,$3,TRUE)`, [p.beylik_id, h.id, gorev]);
      if (gorev === 'bey') {
        await c.query(
          `INSERT INTO taht (beylik_id, player_id) VALUES ($1,$2)
           ON CONFLICT (beylik_id) DO UPDATE SET player_id=EXCLUDED.player_id, oturdu=now()`,
          [p.beylik_id, h.id]);
      }
      await bildirim.ekle(c, { playerId: h.id, tur: 'islem',
        baslik: 'Görev verildi',
        mesaj: `Bey sana ${GOREV_AD[gorev] || gorev} görevini verdi` });
    } else {
      await bildirim.ekle(c, { playerId: h.id, tur: 'islem',
        baslik: 'Görevin alındı', mesaj: 'Bey divandaki görevini kaldırdı' });
    }
    return { hedef: h.username, gorev, kaldirildi: !gorev };
  });
}

// Beyin divan listesi: kim hangi gorevde (yalnizca bey gorur)
async function divanListesi(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const g = await gorevi(c, p.beylik_id, playerId);
    if (g !== 'bey') throw new Error('Divan listesini yalnızca bey görür');

    const { rows: divan } = await c.query(
      `SELECT o.gorev, pl.id, pl.username FROM offices o
         JOIN players pl ON pl.id = o.player_id
        WHERE o.beylik_id=$1 AND o.aktif=TRUE ORDER BY o.id`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    const { rows: adaylar } = await c.query(
      `SELECT id, username FROM players WHERE beylik_id=$1 ORDER BY username`,
      [p.beylik_id]);

    return { divan, adaylar, gorevler: GOREV_AD };
  } finally { c.release(); }
}

async function bekleyenler(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    const g = await gorevi(c, p.beylik_id, playerId);

    const { rows } = await c.query(
      `SELECT o.id, o.islem, o.veri, o.durum, o.at, o.karar_notu,
              pl.username AS isteyen_ad, o.isteyen,
              (SELECT gorev FROM offices of
                WHERE of.beylik_id=o.beylik_id AND of.player_id=o.isteyen
                  AND of.aktif=TRUE ORDER BY of.id DESC LIMIT 1) AS isteyen_gorev
         FROM beylik_onay o JOIN players pl ON pl.id = o.isteyen
        WHERE o.beylik_id=$1 AND o.durum='bekliyor'
        ORDER BY o.at DESC`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    // Herkes YALNIZCA kendisine ait onerileri gorur.
    // Bey kendisine gelen onerileri, gorevli kendi actigi onerileri.
    // Baska gorevlinin onerisi ne beye ne diger gorevliye gorunur.
    const liste = rows.filter(r =>
      g === 'bey' ? Number(r.isteyen) !== Number(playerId) : Number(r.isteyen) === Number(playerId));

    // Yazisma: her onay kaydinin altindaki mesajlar
    const idler = liste.map(r => Number(r.id));
    let mesajlar = [];
    if (idler.length) {
      const m = await c.query(
        `SELECT m.onay_id, m.taraf, m.mesaj, m.at, pl.username
           FROM beylik_onay_mesaj m JOIN players pl ON pl.id = m.yazan
          WHERE m.onay_id = ANY($1::int[])
          ORDER BY m.at`, [idler])
        .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });
      mesajlar = m.rows;
    }

    // Sonuçlanmış son 30 işlem: bey tümünü, görevli kendi önerilerini görür
    const { rows: gecmis } = await c.query(
      `SELECT o.id, o.islem, o.veri, o.durum, o.at, o.karar_notu,
              pl.username AS isteyen_ad, o.isteyen
         FROM beylik_onay o JOIN players pl ON pl.id = o.isteyen
        WHERE o.beylik_id=$1 AND o.durum <> 'bekliyor'
        ORDER BY o.at DESC LIMIT 30`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    const gecmisListe = gecmis.filter(r =>
      g === 'bey' ? Number(r.isteyen) !== Number(playerId) : Number(r.isteyen) === Number(playerId));

    return {
      sonIslemler: gecmisListe.map(r => ({
        id: r.id, islemAd: ISLEM_AD[r.islem] || r.islem,
        isteyenAd: r.isteyen_ad, durum: r.durum,
        at: r.at, kararNotu: r.karar_notu || '', veri: r.veri
      })),
      gorev: g, gorevAd: g ? GOREV_AD[g] : null,
      yetkiler: g ? (YETKI[g] || []) : [],
      beyMi: g === 'bey',
      bekleyen: liste.map(r => ({
        ...r,
        islemAd: ISLEM_AD[r.islem] || r.islem,
        isteyenGorevAd: GOREV_AD[r.isteyen_gorev] || null,
        yazisma: mesajlar.filter(m => Number(m.onay_id) === Number(r.id))
      }))
    };
  } finally { c.release(); }
}

// İşlem isteği: bey ise doğrudan uygulanır, görevli ise onaya düşer
// Gorevli onerisine not ekler; bey de karar notunu yazar.
// Ayni onay kaydina bagli mesajlar sohbet gibi listelenir.
async function mesajYaz(pool, playerId, onayId, metin) {
  metin = String(metin || '').trim().slice(0, 500);
  if (!metin) throw new Error('Mesaj boş olamaz');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const { rows: [o] } = await c.query(
      `SELECT * FROM beylik_onay WHERE id=$1 AND beylik_id=$2`,
      [Number(onayId), p.beylik_id]);
    if (!o) throw new Error('İşlem bulunamadı');

    const g = await gorevi(c, p.beylik_id, playerId);
    if (!g) throw new Error('Bu yazışmayı yalnızca görevliler görür');
    // Gorevli kendi onerisinin, bey kendisine gelen onerin yazismasina yazar.
    if (g === 'bey') {
      if (Number(o.isteyen) === Number(playerId))
        throw new Error('Kendi önerine not yazamazsın');
    } else if (Number(o.isteyen) !== Number(playerId)) {
      throw new Error('Bu öneri sana ait değil');
    }

    const taraf = g === 'bey' ? 'bey' : 'gorevli';
    await c.query(
      `INSERT INTO beylik_onay_mesaj (onay_id, yazan, taraf, mesaj)
       VALUES ($1,$2,$3,$4)`, [o.id, playerId, taraf, metin]);

    // Karsi tarafa bildirim
    if (taraf === 'gorevli') {
      const { rows: [t] } = await c.query(
        `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id])
        .catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
      if (t && t.player_id) {
        await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
          baslik: 'Öneriye not eklendi',
          mesaj: `${p.username}: ${metin}` });
      }
    } else {
      await bildirim.ekle(c, { playerId: o.isteyen, tur: 'islem',
        baslik: 'Bey not yazdı',
        mesaj: `${ISLEM_AD[o.islem] || o.islem}: ${metin}` });
    }

    return { onayId: Number(o.id), taraf, mesaj: metin };
  });
}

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

    // Öneri de kayda geçer: "bekliyor" durumuyla listelenir.
    await c.query(
      `INSERT INTO admin_log (player_id, islem, ayrinti) VALUES ($1,$2,$3)`,
      [playerId, 'divan:' + islem, JSON.stringify({
        beylik: p.beylik_id, durum: 'bekliyor', ozet: '',
        onayId: o.id
      })]).catch(e => { if (e.code !== '42P01') throw e; });

    // Beye bildirim
    const { rows: [t] } = await c.query(
      `SELECT player_id FROM taht WHERE beylik_id=$1`, [p.beylik_id])
      .catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
    if (t && t.player_id) {
      await bildirim.ekle(c, { playerId: t.player_id, tur: 'islem',
        baslik: 'Onay bekleyen işlem',
        mesaj: `${p.username} (${GOREV_AD[y.gorev]}) ${ISLEM_AD[islem]} değişikliği önerdi` });
    }
    // Gorevlinin notu yazismaya duser: bey ayrintiyi burada okur
    const not = String((veri && veri.not) || '').trim().slice(0, 500);
    if (not) {
      await c.query(
        `INSERT INTO beylik_onay_mesaj (onay_id, yazan, taraf, mesaj)
         VALUES ($1,$2,'gorevli',$3)`, [o.id, playerId, not])
        .catch(e => { if (e.code !== '42P01') throw e; });
    }

    // Beyliğe de duyuru
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Onay bekliyor',
      mesaj: `${ISLEM_AD[islem]} için ${p.username} öneri sundu${not ? ' · ' + not : ''}` });

    return { onayBekliyor: true, onayId: o.id };
  });
}

// Onayla ya da reddet (yalnızca bey). Sebep notu zorunlu degil ama
// yazilirsa gorevliye sohbet kutusunda ve bildirimde ulasir.
async function karar(pool, playerId, onayId, kabul, not) {
  const sebep = String(not || '').trim().slice(0, 500);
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
    // Bey yalnizca kendisine gonderilmis oneriyi karara baglar.
    if (Number(o.isteyen) === Number(playerId))
      throw new Error('Kendi önerine karar veremezsin');
    if (o.durum !== 'bekliyor') throw new Error('Bu işlem zaten sonuçlandı');

    // Beyin notu yazismaya duser; kayit alani yoksa sessizce atlanir
    if (sebep) {
      await c.query(
        `INSERT INTO beylik_onay_mesaj (onay_id, yazan, taraf, mesaj)
         VALUES ($1,$2,'bey',$3)`, [o.id, playerId, sebep])
        .catch(e => { if (e.code !== '42P01') throw e; });
      await c.query(
        `UPDATE beylik_onay SET karar_notu=$1, karar_veren=$2 WHERE id=$3`,
        [sebep, playerId, o.id])
        .catch(e => { if (e.code !== '42P01' && e.code !== '42703') throw e; });
    }

    const ek = sebep ? ` · Bey notu: ${sebep}` : '';

    // Divan işlemi kaydı: kim önerdi, kim karar verdi, sonuç ne oldu.
    const logla = async (durum, ozet) => {
      await c.query(
        `INSERT INTO admin_log (player_id, islem, ayrinti)
         VALUES ($1,$2,$3)`,
        [o.isteyen, 'divan:' + o.islem, JSON.stringify({
          beylik: p.beylik_id, durum, ozet: ozet || '',
          kararVeren: playerId, kararVerenAd: p.username, not: sebep || ''
        })]).catch(e => { if (e.code !== '42P01') throw e; });
    };

    if (!kabul) {
      await c.query(
        `UPDATE beylik_onay SET durum='reddedildi', karar_at=now() WHERE id=$1`, [o.id]);
      await logla('reddedildi', sebep);
      await bildirim.ekle(c, { playerId: o.isteyen, tur: 'islem',
        baslik: 'Önerin reddedildi',
        mesaj: `${ISLEM_AD[o.islem] || o.islem} önerisi bey tarafından reddedildi${ek}` });
      return { reddedildi: true, not: sebep };
    }

    const sonuc = await uygula(c, p.beylik_id, o.islem, o.veri || {});
    await c.query(
      `UPDATE beylik_onay SET durum='onaylandi', karar_at=now() WHERE id=$1`, [o.id]);
    await logla('onaylandi', sonuc.ozet);
    await bildirim.ekle(c, { playerId: o.isteyen, tur: 'islem',
      baslik: 'Önerin onaylandı',
      mesaj: `${ISLEM_AD[o.islem] || o.islem}: ${sonuc.ozet}${ek}` });
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'İşlem onaylandı', mesaj: `${ISLEM_AD[o.islem] || o.islem}: ${sonuc.ozet}` });
    return { onaylandi: true, ozet: sonuc.ozet, not: sebep };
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
      return { ozet: `${alan} = ${v} akçe` };
    }

    // Hayvan fiyati: hem satis fiyati yazilir hem stok eklenir
    await c.query(
      `UPDATE beyliks SET fiyatlar = jsonb_set(fiyatlar, ARRAY[$1], to_jsonb($2::int))
        WHERE id=$3`, [alan, v, beylikId]);

    const adet = Math.max(0, Number(veri.madet || 0));
    // Satis onayi: stok eklenmez, hazineden akce cikmaz.
    // Yalnizca fiyat yazilir; oyuncular o fiyattan alir.
    if (false) {
      // Once merkez agilindan dus
      const { rows: [stok] } = await c.query(
        `SELECT adet FROM beylik_agil WHERE beylik_id=$1 AND hayvan_turu=$2`,
        [beylikId, alan]).catch(() => ({ rows: [null] }));
      if (!stok || Number(stok.adet) < adet)
        throw new Error(`Merkez agilinda yeterli ${alan} yok (istenen ${adet})`);

      const birim = sayi(duz(await ayar(c, 'merkez_fiyat_' + alan, 100)));
      const toplam = birim * adet;
      const { rows: [b] } = await c.query(
        `SELECT hazine FROM beyliks WHERE id=$1 FOR UPDATE`, [beylikId]);
      if (Number(b.hazine) < toplam)
        throw new Error(`Beylik hazinesi yetersiz: ${toplam} akçe gerekiyor, hazinede ${b.hazine}`);

      await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [toplam, beylikId]);
      await c.query(
        `UPDATE beylik_agil SET adet = adet - $1 WHERE beylik_id=$2 AND hayvan_turu=$3`,
        [adet, beylikId, alan]);
      // Beylik merkezi havuzuna ekle: oyuncular buradan alir
      await c.query(
        `INSERT INTO beylik_hayvan (beylik_id, tur, adet) VALUES ($1,$2,$3)
         ON CONFLICT (beylik_id, tur) DO UPDATE SET adet = beylik_hayvan.adet + $3`,
        [beylikId, alan, adet]);
      return { ozet: `${adet} ${alan} · satış ${v} akçe · hazineden ${toplam} akçe` };
    }
    return { ozet: `${alan} = ${v} akçe (stok eklenmedi)` };
  }

  if (islem === 'hayvanal') {
    const tur = String(veri.tur || '');
    const oyuncu = Number(veri.oyuncu || 0);
    if (!tur || !oyuncu) throw new Error('Eksik hayvan bilgisi');
    const { rows: [h] } = await c.query(
      `SELECT adet FROM beylik_hayvan WHERE beylik_id=$1 AND tur=$2 FOR UPDATE`,
      [beylikId, tur]);
    if (!h || Number(h.adet) < 1)
      throw new Error(`Beylik merkezinde ${tur} kalmadı`);
    await c.query(
      `UPDATE beylik_hayvan SET adet = adet - 1 WHERE beylik_id=$1 AND tur=$2`,
      [beylikId, tur]);
    const { rows: [a] } = await c.query(
      `SELECT id FROM agillar WHERE player_id=$1 LIMIT 1`, [oyuncu]);
    if (!a) throw new Error('Oyuncunun ağılı yok');
    await c.query(`INSERT INTO hayvanlar (agil_id, tur) VALUES ($1,$2)`, [a.id, tur]);
    await merkez.satisKaydet(c, beylikId, tur);
    return { ozet: `1 ${tur} oyuncuya verildi` };
  }

  if (islem === 'savas') {
    // Sancakbeyi savas acar, bitirir ya da asker toplama cagrisi yapar.
    // Savas yalnizca KENDI BEYLIGI DISINDAKI bir beylige acilir.
    const tur = String(veri.tur || 'toplama');

    if (tur === 'baslat' || tur === 'bitir') {
      const hedefId = Number(veri.hedefId || 0);
      if (!hedefId) throw new Error('Hedef beylik seçilmedi');
      if (hedefId === Number(beylikId))
        throw new Error('Kendi beyliğine savaş açamazsın');

      const { rows: [h] } = await c.query(
        `SELECT id, ad FROM beyliks WHERE id=$1`, [hedefId]);
      if (!h) throw new Error('Hedef beylik bulunamadı');

      const { rows: [biz] } = await c.query(
        `SELECT ad FROM beyliks WHERE id=$1`, [beylikId]);

      if (tur === 'baslat') {
        const { rows: [varMi] } = await c.query(
          `SELECT id FROM savaslar WHERE acan_id=$1 AND hedef_id=$2 AND durum='acik'`,
          [beylikId, hedefId]).catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
        if (varMi) throw new Error(`${h.ad} beyliğine zaten açık bir savaşın var`);

        await c.query(
          `INSERT INTO savaslar (acan_id, hedef_id) VALUES ($1,$2)`,
          [beylikId, hedefId])
          .catch(e => { if (e.code !== '42P01') throw e; });

        // Iki beylige de duyuru: savas karsilikli bildirilir
        await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Savaş ilan edildi',
          mesaj: `${biz.ad}, ${h.ad} beyliğine savaş açtı` });
        await bildirim.ekle(c, { beylikId: hedefId, tur: 'beylik', baslik: 'Savaş ilanı',
          mesaj: `${biz.ad} beyliği sana savaş açtı` });
        return { ozet: `${h.ad} beyliğine savaş açıldı` };
      }

      // bitir
      const { rowCount } = await c.query(
        `UPDATE savaslar SET durum='bitti', bitis_at=now()
          WHERE acan_id=$1 AND hedef_id=$2 AND durum='acik'`,
        [beylikId, hedefId])
        .catch(e => { if (e.code === '42P01') return { rowCount: 0 }; throw e; });
      if (!rowCount) throw new Error(`${h.ad} beyliğine açık savaşın yok`);

      await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Savaş bitti',
        mesaj: `${h.ad} beyliğiyle savaş sona erdi` });
      await bildirim.ekle(c, { beylikId: hedefId, tur: 'beylik', baslik: 'Savaş bitti',
        mesaj: `${biz.ad} beyliğiyle savaş sona erdi` });
      return { ozet: `${h.ad} beyliğiyle savaş bitti` };
    }

    // Asker toplama cagrisi: beylige duyuru
    const adet = Math.max(1, Number(veri.adet || 10));
    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Asker toplama çağrısı',
      mesaj: `Sancakbeyi ${adet} asker istiyor` });
    return { ozet: `${adet} asker için çağrı yapıldı` };
  }

  if (islem === 'sur') {
    // SUR İŞ İLANI: bey onaylayınca 10 kişilik iş ilanı açılır.
    // Her işçi 50 taş harcar; 10 işçi tamamlanınca sur biter (+100 savunma).
    // İşçiler aynı anda başlamak zorunda değil.
    const TAS = sayi(duz(await ayar(c, 'sur_tas', 500)));
    const ISCI = sayi(duz(await ayar(c, 'sur_iscileri', 10)));
    const TAS_ISCI = sayi(duz(await ayar(c, 'sur_tas_isci', 50)));
    const SAVUNMA_EK = sayi(duz(await ayar(c, 'sur_savunma', 100)));

    // Zaten sur var mı?
    const { rows: [varMi] } = await c.query(
      `SELECT sur FROM beyliks WHERE id=$1`, [beylikId])
      .catch(async () => {
        const r = await c.query(`SELECT * FROM beyliks WHERE id=$1`, [beylikId]);
        return { rows: [{ sur: r.rows[0] && r.rows[0].sur }] };
      });
    if (varMi && Number(varMi.sur) > 0)
      throw new Error('Bu beyliğin suru zaten var.');

    // Taş yeterli mi? İnşa başlamadan depoda olmalı.
    const { rows: [stok] } = await c.query(
      `SELECT qty FROM beylik_envanter WHERE beylik_id=$1 AND item_id='tas'`,
      [beylikId]);
    if (!stok || Number(stok.qty) < TAS)
      throw new Error(`Beylik deposunda ${stok ? stok.qty : 0} taş var, `
        + `sur için ${TAS} taş gerekiyor.`);

    // Açık sur ilanı var mı?
    const { rows: [acik] } = await c.query(
      `SELECT id FROM ilanlar
        WHERE beylik_id=$1 AND aktif=TRUE
          AND (tip='sur' OR is_turu='sur')`,
      [beylikId]).catch(() => ({ rows: [null] }));
    if (acik) throw new Error('Zaten açık bir sur iş ilanı var.');

    // 10 kişilik iş ilanı: tip='sur' (kısıt schema_v79 ile genişletildi).
    // is_turu da yazılır: eski kurulumlarda sütun varsa oradan da okunur.
    const { rows: [i] } = await c.query(
      `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan,
                            veren_id, is_turu, aktif)
       VALUES ($1,'sur','tas','kazma',$2,$3,NULL,'sur',TRUE) RETURNING id`,
      [beylikId, TAS_ISCI, ISCI]);

    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Sur iş ilanı',
      mesaj: `Sur için ${ISCI} işçi aranıyor · her işçi ${TAS_ISCI} taş harcar` });
    return { ozet: `sur iş ilanı açıldı · ${ISCI} işçi · işçi başı ${TAS_ISCI} taş` };
  }

  if (islem === 'nobet') {
    // Nöbetçi asker ilanı: 1 gün sürer, 20 akçe, 3-5 kişi
    const ucret = sayi(duz(await ayar(c, 'nobet_ucret', 20)));
    // Nöbetçi sayısı: en az 1, en fazla nobet_max (varsayılan 10).
    // Kontenjan kadar kişi alınır; her biri +5 savunma +5 saldırı.
    const enAz = 1;
    const enCok = sayi(duz(await ayar(c, 'nobet_max', 10)));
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
    // Tip kısıtı eski şemalarda 'nobet'e izin vermez. Bu yüzden ekleme
    // SAVEPOINT içinde denenir; hata olursa işlem geri alınır ve işlem bloğu
    // "aborted" durumuna düşmeden mevcut tiplerden biriyle yeniden denilir.
    let i;
    await c.query('SAVEPOINT nobet_ekle');
    try {
      const r = await c.query(
        `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan,
                              veren_id, is_turu, aktif)
         VALUES ($1,'nobet','odun','bicak',$2,$3,NULL,'nobet',TRUE) RETURNING id`,
        [beylikId, ucret, kisi]);   // kontenjan = nöbetçi sayısı
      i = r.rows[0];
      await c.query('RELEASE SAVEPOINT nobet_ekle');
    } catch (e) {
      // İşlem geri alınır: bundan sonraki komutlar yine çalışabilir.
      await c.query('ROLLBACK TO SAVEPOINT nobet_ekle');
      const r = await c.query(
        `INSERT INTO ilanlar (beylik_id, tip, urun_id, arac_id, ucret, kontenjan,
                              veren_id, is_turu, aktif)
         VALUES ($1,'maden','demir','kazma',$2,$3,NULL,'nobet',TRUE) RETURNING id`,
        [beylikId, ucret, kisi]);
      i = r.rows[0];
    }

    await c.query(`UPDATE beyliks SET hazine = hazine - $1 WHERE id=$2`, [toplam, beylikId]);

    // NOBETCI KAYDI BURADA ACILMAZ. Ilan yalnizca kac kisilik oldugunu
    // belirtir; nöbetçi kaydi her BASVURAN oyuncu icin iseGir'de acilir.
    // Böylece savunma, gercek nöbetçi sayisindan hesaplanir.
    const N_S = sayi(duz(await ayar(c, 'nobetci_savunma', 5)));
    const N_A = sayi(duz(await ayar(c, 'nobetci_saldiri', 5)));

    await bildirim.ekle(c, { beylikId, tur: 'beylik', baslik: 'Nöbetçi ilanı',
      mesaj: `${kisi} kişilik nöbet ilanı · ${ucret} akçe · ${gun} gün · `
        + `her nöbetçi +${N_S} savunma +${N_A} saldırı` });
    return { ozet: `${kisi} kişilik nöbet ilanı (${toplam} akçe)` };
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

module.exports = { bekleyenler, istek, karar, mesajYaz, gorevAta, divanListesi,
  uygula, gorevi, yetkili,
  YETKI, GOREV_AD, ISLEM_AD };
