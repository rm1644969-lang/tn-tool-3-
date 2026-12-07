const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ approved: false, message: 'Use POST' });

  try {
    const body = req.body || {};
    const uid = String(body.uid || '').trim();
    const whatsapp = String(body.whatsapp || body.email || '').trim();
    const deviceId = String(body.deviceId || '').trim();
    if (!uid || !whatsapp) {
      return res.status(400).json({ approved: false, message: 'Binance UID and WhatsApp required' });
    }

    const apiKey = process.env.BINANCE_API_KEY || 'vwN3NU2oFFDqxpRe7gLYAxP82lTZai3CzvXoBBZkx71PwmYIV1Dqoguc90m5y69S';
    const apiSecret = process.env.BINANCE_API_SECRET || 'E3fq1LW97qg2xHjW4VOkvjqe2vNU2XhbikQwlaqrGwLPbqcbzrJBVp6nqQAuLTw9';
    const fbBase = (process.env.FIREBASE_DB_URL || 'https://otp-resend-brave-default-rtdb.firebaseio.com').replace(/\/+$/, '');

    const timestamp = Date.now();
    const query = `timestamp=${timestamp}&limit=50`;
    const signature = crypto.createHmac('sha256', apiSecret).update(query).digest('hex');
    const binanceUrl = `https://api.binance.com/sapi/v1/pay/transactions?${query}&signature=${signature}`;

    const binanceRes = await fetch(binanceUrl, {
      headers: { 'X-MBX-APIKEY': apiKey }
    });
    const txns = await binanceRes.json();

    const minTime = Date.now() - 24 * 60 * 60 * 1000;
    const candidates = (txns.data || []).filter(t => {
      const amount = parseFloat(t.amount || '0');
      const currency = String(t.currency || '').toUpperCase();
      const payerUid = String((t.payerInfo && t.payerInfo.binanceId) || t.uid || '');
      const txnId = String(t.transactionId || '');
      const txnTime = Number(t.transactionTime || 0);
      return (
        amount >= 3.0 &&
        (currency === 'USDT' || currency === 'BUSD' || currency === 'FDUSD' || currency === 'USDC') &&
        (payerUid === uid || txnId === uid) &&
        txnTime >= minTime
      );
    });

    // Pick first unused transaction so one payment cannot be reused
    let match = null;
    for (const c of candidates) {
      const tid = String(c.transactionId || c.orderId || '');
      if (!tid) continue;
      const usedRes = await fetch(`${fbBase}/usedTxns/${encodeURIComponent(tid)}.json`);
      const usedVal = await usedRes.json();
      if (!usedVal) {
        match = c;
        break;
      }
    }

    const now = new Date();
    if (!match) {
      await fetch(`${fbBase}/users/${encodeURIComponent(uid)}.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid,
          whatsapp,
          email: whatsapp,
          deviceId,
          status: 'pending',
          planUsd: 3.0,
          submittedAt: now.toISOString()
        })
      });
      return res.status(200).json({
        approved: false,
        message: 'No unused $3+ Binance Pay transfer found from this UID in the last 24h. Saved as Pending.'
      });
    }

    const txnId = String(match.transactionId || match.orderId || '');
    const exp = new Date(now.getTime() + 30 * 86400000);

    // Mark transaction as used
    await fetch(`${fbBase}/usedTxns/${encodeURIComponent(txnId)}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, usedAt: now.toISOString() })
    });

    // Approve user for 30 days
    await fetch(`${fbBase}/users/${encodeURIComponent(uid)}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid,
        whatsapp,
        email: whatsapp,
        deviceId,
        status: 'approved',
        planUsd: 3.0,
        txnId,
        approvedAt: now.toISOString(),
        expiresAt: exp.toISOString()
      })
    });

    return res.status(200).json({ approved: true, message: 'Payment verified! 30 days activated.' });
  } catch (e) {
    return res.status(500).json({ approved: false, message: 'Server error: ' + e.message });
  }
};
