// BEYLİKLER ÇAĞI - Herkesin yapabildiği doğa işleri: balık tutma, odun kesme
// Bu işlerde çıkan ürün OYUNCUDA kalır; beyliğe dönmez.
// Odun kesmek için balta gerekir (envanterde olmalı), balık için araç gerekmez.
const inv = require('./inventory');
const { tx, ayar, sayi, duz } = inv;

async function durum(pool, playerId) {
  const c = await pool.connect();
  try {
    const { rows: [p] } = await c.query(
      `SELECT p.busy_until, p.busy_reason, b.kiyi, b.orman, b.ad AS beylik
         FROM players p JOIN beyliks b ON b.id = p.beylik_id WHERE p.id=$1`, [playerId]);
    const sure = await c.query(
      `SELECT id, tip, urun_id, arac_id, bitis, bitti FROM calismalar
        WHERE player_id=$1 AND ilan_id IS NULL AND bitti=FALSE
        ORDER BY basladi DESC LIMIT 1`, [playerId]);
    const { rows: [balta] } = await c.query(
      `SELECT qty FROM inventory WHERE player_id=$1 AND item_id='balta'`, [playerId]);
    return {
      beylik: p.beylik, deniz: p.kiyi, orman: p.orman,
      mesgul: p.busy_until && new Date(p.busy_until) > new Date() ? p.busy_reason : null,
      calisma: sure.rows[0] || null,
      balta: balta ? Number(balta.qty) : 0
    };
  } finally { c.release(); }
}

// tip: 'balik' ya da 'odun'
async function basla(pool, playerId, tip) {
  if (!['balik', 'odun'].includes(tip)) throw new Error('Geçersiz iş');
  return tx(pool, async c => {
    const { rows: [p] } = await c.query(
      `SELECT p.*, b.kiyi, b.orman FROM players p JOIN beyliks b ON b.id=p.beylik_id
        WHERE p.id=$1 FOR UPDATE`, [playerId]);
    if (p.busy_until && new Date(p.busy_until) > new Date())
      throw new Error('Şu an bir işle meşgulsün');
    if (tip === 'balik' && !p.kiyi)
      throw new Error('Bu beylikte deniz yok, balık tutamazsın');
    if (tip === 'odun' && !p.orman)
      throw new Error('Bu beylikte orman yok, ağaç kesemezsin');

    const gerekli = tip === 'odun' ? 'balta' : null;
    if (gerekli) {
      const { rows: [a] } = await c.query(
        `SELECT qty FROM inventory WHERE player_id=$1 AND item_id=$2`, [playerId, gerekli]);
      if (!a || Number(a.qty) < 1) throw new Error('Ağaç kesmek için balta gerekir');
    }

    const urunId = tip === 'odun' ? 'kereste' : 'balik';
    const gun = sayi(duz(await ayar(c, 'is_sure_gun', 1)));
    const saat = sayi(duz(await ayar(c, 'is_gunu_saat', 1)));
    const bitis = new Date(Date.now() + gun * saat * 60 * 60 * 1000);

    const { rows: [cal] } = await c.query(
      `INSERT INTO calismalar (player_id, tip, urun_id, arac_id, ucret, bitis)
       VALUES ($1,$2,$3,$4,0,$5) RETURNING id, bitis`,
      [playerId, tip, urunId, gerekli || 'el', bitis]);
    await c.query(`UPDATE players SET busy_until=$2, busy_reason=$3 WHERE id=$1`,
      [playerId, bitis, tip === 'odun' ? 'Odun kesme' : 'Balık tutma']);
    return { calismaId: cal.id, tip, urun: urunId, bitis };
  });
}

async function topla(pool, playerId, calismaId) {
  return tx(pool, async c => {
    const { rows: [cal] } = await c.query(
      `SELECT * FROM calismalar WHERE id=$1 AND player_id=$2 FOR UPDATE`, [calismaId, playerId]);
    if (!cal) throw new Error('Çalışma bulunamadı');
    if (cal.teslim) throw new Error('Bu iş zaten toplandı');
    if (new Date(cal.bitis) > new Date()) throw new Error('İş süresi henüz dolmadı');

    const anahtar = cal.tip === 'odun' ? 'odun_cikti' : 'balik_cikti';
    const yedek = cal.tip === 'odun' ? 5 : 3;
    const cikti = sayi(duz(await ayar(c, anahtar, yedek)));
    await inv.ekle(c, playerId, cal.urun_id, cikti);   // ürün oyuncuda kalır
    await c.query(`UPDATE calismalar SET bitti=TRUE, teslim=TRUE WHERE id=$1`, [cal.id]);
    await c.query(`UPDATE players SET busy_until=NULL, busy_reason=NULL WHERE id=$1`, [playerId]);
    return { urun: cal.urun_id, cikti };
  });
}

module.exports = { durum, basla, topla };
