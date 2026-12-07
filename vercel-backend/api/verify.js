const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ approved: false, message: 'Use POST' });
  }

  try {
    const { uid, email } = req.body || {};
    if (!uid || !email) {
      return res.status(400).json({ approved: false, message: 'UID and Gmail required' });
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

    const minTime = Date.now() - 24 * 60 * 60 * 1000; // last 24 hours
    const match = (txns.data || []).find(t => {
      const amount = parseFloat(t.amount || '0');
      const currency = String(t.currency || '').toUpperCase();
      const payerUid = String((t.payerInfo && t.payerInfo.binanceId) || t.uid || '');
      const txnTime = Number(t.transactionTime || 0);
      return (
        amount >= 3.0 &&
        (currency === 'USDT' || currency === 'BUSD' || currency === 'FDUSD' || currency === 'USDC') &&
        payerUid === String(uid).trim() &&
        txnTime >= minTime
      );
    });

    const now = new Date();
    if (!match) {
      await fetch(`${fbBase}/users/${encodeURIComponent(uid)}.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid,
          email,
          status: 'pending',
          planUsd: 3.0,
          submittedAt: now.toISOString()
        })
      });
      return res.status(200).json({
        approved: false,
        message: 'No $3+ Binance Pay transfer found from this UID in the last 24h. Saved as Pending.'
      });
    }

    const exp = new Date(now.getTime() + 30 * 86400000);
    await fetch(`${fbBase}/users/${encodeURIComponent(uid)}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid,
        email,
        status: 'approved',
        planUsd: 3.0,
        txnId: match.transactionId || '',
        approvedAt: now.toISOString(),
        expiresAt: exp.toISOString()
      })
    });

    return res.status(200).json({ approved: true, message: 'Payment verified! 30 days activated.' });
  } catch (e) {
    return res.status(500).json({ approved: false, message: 'Server error: ' + e.message });
  }
};
