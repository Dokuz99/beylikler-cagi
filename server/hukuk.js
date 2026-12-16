// BEYLİKLER ÇAĞI - Kadı makamı: davalar, cezalar ve zindan
// Kadı kararı ANINDA uygulanır; bey onayına düşmez.
// Davaları ve sonuçlarını herkes görebilir.
const inv = require('./inventory');
const bildirim = require('./bildirim');
const { tx, ayar, sayi, duz } = inv;

// Oyuncunun bu beydeki görevi: 'bey' | 'kadi' | ... | null
async function gorevi(c, beylikId, playerId) {
  const { rows: [t] } = await c.query(
    `SELECT player_id FROM taht WHERE beylik_id=$1`, [beylikId])
    .catch(() => ({ rows: [null] }));
  if (t && Number(t.player_id) === Number(playerId)) return 'bey';
  const { rows: [o] } = await c.query(
    `SELECT gorev FROM offices WHERE beylik_id=$1 AND player_id=$2 AND aktif=TRUE
      ORDER BY id DESC LIMIT 1`, [beylikId, playerId])
    .catch(() => ({ rows: [null] }));
  return o ? o.gorev : null;
}

async function kadıMi(c, beylikId, playerId) {
  return (await gorevi(c, beylikId, playerId)) === 'kadi';
}

// Davalar ve kararlar: HERKES görebilir.
// Kişisel bilgi dışında bir kısıt yok; konu, taraflar ve karar açık yazılır.
async function liste(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, COALESCE(bulundugu_beylik, beylik_id) AS yer_id
         FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const gorev = await gorevi(c, p.beylik_id, playerId);
    const kadı = gorev === 'kadi';

    const { rows: davalar } = await c.query(
      `SELECT d.id, d.konu, d.aciklama, d.durum, d.karar, d.ceza_tur, d.ceza_deger,
              d.ceza_bitis, d.at, d.karar_at, d.beylik_id, b.ad AS beylik,
              s.username AS sikayetci_ad, d.sikayetci,
              k.username AS sanik_ad, d.sanik,
              ka.username AS kadi_ad
         FROM davalar d
         JOIN beyliks b ON b.id = d.beylik_id
         JOIN players s ON s.id = d.sikayetci
         JOIN players k ON k.id = d.sanik
         LEFT JOIN players ka ON ka.id = d.kadi
        ORDER BY d.at DESC LIMIT 100`)
      .catch(e => { if (e.code === '42P01') return { rows: [] }; throw e; });

    return {
      beylik: p.beylik_id,
      yer: p.yer_id,
      gorev, kadıMi: kadı,
      // Kadı yalnızca kendi beyliğinin bekleyen davalarına karar verir.
      // Şikâyet edilen mesajın içeriği YALNIZCA kadıya gönderilir;
      // herkes açık listede konu ve tarafları görür, mesajı görmez.
      davalar: davalar.map(d => {
        const acik = String(d.aciklama || '');
        const i = acik.indexOf('Şikâyet edilen mesaj:');
        const mesajKismi = i >= 0 ? acik.slice(i) : '';
        const kadıGorecek = kadı && Number(d.beylik_id) === Number(p.beylik_id);
        return {
          ...d,
          // Kadı değilse mesaj kısmı ve ham açıklama gönderilmez
          aciklama: kadıGorecek
            ? acik
            : (i > 0 ? acik.slice(0, i).trim() : acik),
          sikayetMesaji: kadıGorecek ? mesajKismi.replace('Şikâyet edilen mesaj:', '').trim() : null,
          benim: Number(d.sikayetci) === Number(playerId) || Number(d.sanik) === Number(playerId),
          kararVerebilir: kadıGorecek && d.durum === 'bekliyor'
        };
      }),
      kurallar: {
        zindanMin: sayi(duz(await ayar(c, 'zindan_min_gun', 1))),
        zindanMax: sayi(duz(await ayar(c, 'zindan_max_gun', 3))),
        cezaMax: sayi(duz(await ayar(c, 'kadi_ceza_max', 100)))
      }
    };
  } finally { c.release(); }
}

// Şikâyet aç: bir oyuncu diğerinden davacı olur.
// Kendi beyliğinde olduğun beyliğin kadısına düşer.
async function sikayet(pool, playerId, sanikId, konu, aciklama) {
  konu = String(konu || '').trim().slice(0, 120);
  aciklama = String(aciklama || '').trim().slice(0, 500);
  if (!konu) throw new Error('Şikâyet konusu gerekli');
  sanikId = Number(sanikId);
  if (!sanikId) throw new Error('Şikâyet edilecek kişi seçilmedi');
  if (sanikId === Number(playerId)) throw new Error('Kendini şikâyet edemezsin');

  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    const { rows: [s] } = await c.query(
      `SELECT username, beylik_id FROM players WHERE id=$1`, [sanikId]);
    if (!s) throw new Error('Şikâyet edilen kişi bulunamadı');

    // Önce aynı konuda bekleyen dava var mı?
    const { rows: [varMi] } = await c.query(
      `SELECT id FROM davalar WHERE sikayetci=$1 AND sanik=$2 AND konu=$3 AND durum='bekliyor'`,
      [playerId, sanikId, konu]).catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
    if (varMi) throw new Error('Bu konuda bekleyen bir davan zaten var');

    const { rows: [d] } = await c.query(
      `INSERT INTO davalar (beylik_id, sikayetci, sanik, konu, aciklama)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [p.beylik_id, playerId, sanikId, konu, aciklama]);

    // Beyliğe ve sanığa haber ver
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Yeni dava', mesaj: `${p.username} → ${s.username}: ${konu}` });
    await bildirim.ekle(c, { playerId: sanikId, tur: 'islem',
      baslik: 'Hakkında dava açıldı',
      mesaj: `${p.username} seni şikâyet etti: ${konu}` });

    return { davaId: d.id, sanik: s.username, konu };
  });
}

// Kadı kararı: ANINDA uygulanır, bey onayına düşmez.
// cezaTur: 'zindan' | 'akce' | 'beraat'
async function karar(pool, playerId, davaId, cezaTur, cezaDeger, kararMetni) {
  cezaTur = String(cezaTur || '').trim();
  if (!['zindan', 'akce', 'beraat'].includes(cezaTur))
    throw new Error('Geçersiz ceza türü');
  kararMetni = String(kararMetni || '').trim().slice(0, 500);

  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');
    if (!(await kadıMi(c, p.beylik_id, playerId)))
      throw new Error('Bu kararı yalnızca kadı verir');

    const { rows: [d] } = await c.query(
      `SELECT * FROM davalar WHERE id=$1 FOR UPDATE`, [Number(davaId)]);
    if (!d) throw new Error('Dava bulunamadı');
    if (Number(d.beylik_id) !== Number(p.beylik_id))
      throw new Error('Bu dava senin beyliğinde değil');
    if (d.durum !== 'bekliyor') throw new Error('Bu dava zaten sonuçlandı');

    const { rows: [s] } = await c.query(
      `SELECT username, akce FROM players WHERE id=$1 FOR UPDATE`, [d.sanik]);
    if (!s) throw new Error('Sanık bulunamadı');

    let ceza = 0, bitis = null, ozet = '';

    if (cezaTur === 'zindan') {
      const enAz = sayi(duz(await ayar(c, 'zindan_min_gun', 1)));
      const enCok = sayi(duz(await ayar(c, 'zindan_max_gun', 3)));
      const gun = Number(cezaDeger);
      if (!Number.isInteger(gun) || gun < enAz || gun > enCok)
        throw new Error(`Zindan süresi ${enAz}-${enCok} gün arasında olmalı`);
      ceza = gun;
      bitis = new Date(Date.now() + gun * 24 * 60 * 60 * 1000);
      await c.query(
        `UPDATE players SET zindan_bitis=$2, zindan_sebep=$3 WHERE id=$1`,
        [d.sanik, bitis, `${d.konu}`]);
      ozet = `${s.username} ${gun} gün zindana atıldı`;
    } else if (cezaTur === 'akce') {
      const enCok = sayi(duz(await ayar(c, 'kadi_ceza_max', 100)));
      const tutar = Number(cezaDeger);
      if (!Number.isFinite(tutar) || tutar < 1 || tutar > enCok)
        throw new Error(`Ceza 1-${enCok} akçe arasında olmalı`);
      // Kasada varsa al, yoksa alabildiği kadar
      const alinan = Math.min(tutar, Number(s.akce) || 0);
      if (alinan > 0)
        await c.query(`UPDATE players SET akce = akce - $1 WHERE id=$2`, [alinan, d.sanik]);
      ceza = alinan;
      ozet = `${s.username} ${alinan} akçe ceza ödedi`;
    } else {
      ozet = `${s.username} beraat etti`;
    }

    await c.query(
      `UPDATE davalar SET durum='karar', karar=$2, ceza_tur=$3, ceza_deger=$4,
              ceza_bitis=$5, kadi=$6, karar_at=now()
        WHERE id=$1`,
      [d.id, kararMetni, cezaTur, ceza, bitis, playerId]);

    // İki tarafa ve beyliğe haber ver
    const mesaj = `${d.konu} · ${ozet}${kararMetni ? ' · ' + kararMetni : ''}`;
    await bildirim.ekle(c, { playerId: d.sikayetci, tur: 'islem',
      baslik: 'Dava sonuçlandı', mesaj });
    if (Number(d.sikayetci) !== Number(d.sanik))
      await bildirim.ekle(c, { playerId: d.sanik, tur: 'islem',
        baslik: 'Dava sonuçlandı', mesaj });
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Kadı kararı', mesaj });

    return { davaId: d.id, cezaTur, ceza, ozet, bitis };
  });
}

// Zindanda mı? Kalan süre (saat) döner; değilse null.
async function zindanDurumu(c, playerId) {
  const { rows: [p] } = await c.query(
    `SELECT zindan_bitis, zindan_sebep FROM players WHERE id=$1`, [playerId])
    .catch(e => { if (e.code === '42703') return { rows: [null] }; throw e; });
  if (!p || !p.zindan_bitis) return null;
  if (new Date(p.zindan_bitis) <= new Date()) return null;
  return { bitis: p.zindan_bitis, sebep: p.zindan_sebep };
}

// Zindandaki oyuncuya engel: konum kontrolü yapan modüller çağırır
async function zindanKontrol(c, playerId) {
  const z = await zindanDurumu(c, playerId);
  if (z) throw new Error(`Zindandasın (${z.sebep}). Çıkış: `
    + new Date(z.bitis).toLocaleString('tr-TR'));
}

// Han sohbetindeki bir mesajdan şikâyet aç.
// Şikâyet KADIYA ve ilgili beyliğin DİVANINA raporlanır.
async function mesajdanSikayet(pool, playerId, mesajId, konu, aciklama) {
  mesajId = Number(mesajId);
  if (!mesajId) throw new Error('Şikâyet edilecek mesaj seçilmedi');
  konu = String(konu || '').trim().slice(0, 120);
  aciklama = String(aciklama || '').trim().slice(0, 500);

  return tx(pool, async c => {
    // Mesajı ve yazarını bul
    const { rows: [m] } = await c.query(
      `SELECT h.id, h.mesaj, h.player_id, h.beylik_id, pl.username
         FROM han_sohbet h JOIN players pl ON pl.id = h.player_id
        WHERE h.id=$1`, [mesajId])
      .catch(e => { if (e.code === '42P01') return { rows: [null] }; throw e; });
    if (!m) throw new Error('Mesaj bulunamadı');
    if (Number(m.player_id) === Number(playerId))
      throw new Error('Kendi mesajını şikâyet edemezsin');

    const { rows: [p] } = await c.query(
      `SELECT beylik_id, username FROM players WHERE id=$1`, [playerId]);
    if (!p) throw new Error('Oyuncu bulunamadı');

    // Konu yazılmadıysa mesajın ilk kısmından türetilir
    if (!konu) konu = ('Sohbet mesajı: ' + String(m.mesaj).slice(0, 80));

    // Şikâyet edilen mesajın TAM METNİ davaya yazılır; kadı içeriği görür.
    const mesajMetni = String(m.mesaj || '').slice(0, 500);
    const aciklamaTam = [
      aciklama,
      `Şikâyet edilen mesaj: "${mesajMetni}"`
    ].filter(Boolean).join('\n').slice(0, 1000);

    const { rows: [d] } = await c.query(
      `INSERT INTO davalar (beylik_id, sikayetci, sanik, konu, aciklama)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [p.beylik_id, playerId, m.player_id, konu, aciklamaTam]);

    // Mesaj bağlantısı ve kaynak: şemalar eskiyse sessizce atlanır
    await c.query(`UPDATE davalar SET mesaj_id=$2, kaynak='sohbet' WHERE id=$1`,
      [d.id, mesajId]).catch(() => {});

    // KADIYA rapor
    const { rows: kadilar } = await c.query(
      `SELECT player_id FROM offices
        WHERE beylik_id=$1 AND gorev='kadi' AND aktif=TRUE`, [p.beylik_id])
      .catch(() => ({ rows: [] }));
    for (const k of kadilar) {
      await bildirim.ekle(c, { playerId: k.player_id, tur: 'islem',
        baslik: 'Yeni şikâyet (Han)',
        mesaj: `${p.username} → ${m.username}: ${konu}`
          + ` · mesaj: "${String(m.mesaj || '').slice(0, 120)}"` });
    }

    // DİVANA rapor: beylik duyurusu ve divan üyeleri
    await bildirim.ekle(c, { beylikId: p.beylik_id, tur: 'beylik',
      baslik: 'Han şikâyeti',
      mesaj: `${p.username}, ${m.username} adlı oyuncuyu şikâyet etti: ${konu}` });
    const { rows: divan } = await c.query(
      `SELECT player_id FROM offices
        WHERE beylik_id=$1 AND aktif=TRUE AND gorev <> 'kadi'`, [p.beylik_id])
      .catch(() => ({ rows: [] }));
    for (const g of divan) {
      await bildirim.ekle(c, { playerId: g.player_id, tur: 'islem',
        baslik: 'Divana rapor',
        mesaj: `Han şikâyeti: ${p.username} → ${m.username} · ${konu}` });
    }

    // Sanığa haber
    await bildirim.ekle(c, { playerId: m.player_id, tur: 'islem',
      baslik: 'Hakkında şikâyet var',
      mesaj: `${p.username} seni Handaki mesajın için şikâyet etti: ${konu}` });

    return { davaId: d.id, sanik: m.username, konu,
      kadiSayisi: kadilar.length, divanSayisi: divan.length };
  });
}

module.exports = { liste, sikayet, mesajdanSikayet, karar, zindanDurumu,
  zindanKontrol, kadıMi };
