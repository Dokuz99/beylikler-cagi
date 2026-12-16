// BEYLİKLER ÇAĞI - Envanter işlemleri
const LIMIT_ANAHTAR = 'envanter_limit';

async function ayar(c, key, yedek) {
  const { rows } = await c.query(`SELECT value FROM game_config WHERE key=$1`, [key]);
  return rows.length ? rows[0].value : yedek;
}
const sayi = v => Number(v);
const duz = v => String(v).replace(/^"|"$/g, '');

async function tx(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { c.release(); }
}

async function limit(c, playerId) {
  const ham = await ayar(c, LIMIT_ANAHTAR, 50);
  const normal = sayi(duz(ham));
  // Yonetici icin envanter siniri yok: hediye ve test icin gerekli.
  if (playerId) {
    const { rows: [p] } = await c.query(
      `SELECT admin FROM players WHERE id=$1`, [playerId])
      .catch(() => ({ rows: [null] }));
    if (p && p.admin) return Number.MAX_SAFE_INTEGER;
  }
  return normal;
}

async function agirlik(c, playerId) {
  const { rows } = await c.query(
    `SELECT COALESCE(SUM(i.qty * it.agirlik),0)::float8 AS w
       FROM inventory i JOIN items it ON it.id = i.item_id
      WHERE i.player_id=$1`, [playerId]);
  return rows.length ? Number(rows[0].w) : 0;
}

async function ekle(c, playerId, itemId, adet) {
  adet = Number(adet);
  if (!Number.isFinite(adet) || adet <= 0) throw new Error('Geçersiz adet');
  const { rows: [it] } = await c.query(`SELECT id, agirlik FROM items WHERE id=$1`, [itemId]);
  if (!it) throw new Error('Bilinmeyen ürün: ' + itemId);
  const s = await limit(c, playerId);
  const w = await agirlik(c, playerId);
  if (w + Number(it.agirlik) * adet > s)
    throw new Error(`Envanter dolu (${w.toFixed(0)}/${s} birim)`);
  await c.query(
    `INSERT INTO inventory (player_id, item_id, qty) VALUES ($1,$2,$3)
     ON CONFLICT (player_id, item_id) DO UPDATE SET qty = inventory.qty + EXCLUDED.qty`,
    [playerId, itemId, adet]);
}

async function dus(c, playerId, itemId, adet) {
  adet = Number(adet);
  if (!Number.isFinite(adet) || adet <= 0) throw new Error('Geçersiz adet');
  const { rowCount } = await c.query(
    `UPDATE inventory SET qty = qty - $3
      WHERE player_id=$1 AND item_id=$2 AND qty > $3`, [playerId, itemId, adet]);
  if (rowCount) return;
  const { rowCount: tam } = await c.query(
    `DELETE FROM inventory WHERE player_id=$1 AND item_id=$2 AND qty = $3`,
    [playerId, itemId, adet]);
  if (!tam) throw new Error('Envanterde bu kadar ürün yok');
}

async function listele(c, playerId) {
  const { rows } = await c.query(
    `SELECT i.item_id, it.ad, it.simge, it.kategori, it.agirlik, i.qty,
            ROUND(i.qty * it.agirlik, 2) AS toplam_agirlik
       FROM inventory i JOIN items it ON it.id = i.item_id
      WHERE i.player_id=$1 ORDER BY it.kategori, it.ad`, [playerId]);
  const s = await limit(c, playerId);
  return { urunler: rows, agirlik: await agirlik(c, playerId),
    // Admin icin sinirsiz: ekranda 0 gostermek yerine buyuk deger
    limit: s === Number.MAX_SAFE_INTEGER ? 0 : s,
    sinirsiz: s === Number.MAX_SAFE_INTEGER };
}

// --- BEYLİK ENVANTERİ -------------------------------------------------------
async function beylikEkle(c, beylikId, itemId, adet) {
  // TABLO KURALI: qty > 0. Sıfır ya da negatif adet yazılamaz.
  adet = Number(adet);
  if (!Number.isFinite(adet) || adet <= 0) return;   // sessizce atla
  await c.query(
    `INSERT INTO beylik_envanter (beylik_id, item_id, qty) VALUES ($1,$2,$3)
     ON CONFLICT (beylik_id, item_id) DO UPDATE SET qty = beylik_envanter.qty + EXCLUDED.qty`,
    [beylikId, itemId, adet]);
}

async function beylikDus(c, beylikId, itemId, adet) {
  adet = Number(adet);
  if (!Number.isFinite(adet) || adet <= 0) return;
  const { rowCount } = await c.query(
    `UPDATE beylik_envanter SET qty = qty - $3
      WHERE beylik_id=$1 AND item_id=$2 AND qty > $3`, [beylikId, itemId, adet]);
  if (rowCount) return;
  const { rowCount: tam } = await c.query(
    `DELETE FROM beylik_envanter WHERE beylik_id=$1 AND item_id=$2 AND qty = $3`,
    [beylikId, itemId, adet]);
  if (!tam) throw new Error('Beylik envanterinde bu kadar yok');
}

async function beylikListele(c, beylikId) {
  const { rows } = await c.query(
    `SELECT b.item_id, i.ad, i.simge, i.kategori, b.qty
       FROM beylik_envanter b JOIN items i ON i.id = b.item_id
      WHERE b.beylik_id=$1 ORDER BY i.kategori, i.ad`, [beylikId]);
  return rows;
}

module.exports = { tx, ayar, sayi, duz, ekle, dus, listele, agirlik, limit,
  beylikEkle, beylikDus, beylikListele };
