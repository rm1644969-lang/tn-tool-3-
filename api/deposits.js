const crypto = require('crypto');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const apiKey = process.env.BINANCE_API_KEY || 'vwN3NU2oFFDqxpRe7gLYAxP82lTZai3CzvXoBBZkx71PwmYIV1Dqoguc90m5y69S';
    const apiSecret = process.env.BINANCE_API_SECRET || 'E3fq1LW97qg2xHjW4VOkvjqe2vNU2XhbikQwlaqrGwLPbqcbzrJBVp6nqQAuLTw9';

    const timestamp = Date.now();
    const query = `timestamp=${timestamp}&limit=50`;
    const signature = crypto.createHmac('sha256', apiSecret).update(query).digest('hex');
    const url = `https://api.binance.com/sapi/v1/pay/transactions?${query}&signature=${signature}`;

    const r = await fetch(url, { headers: { 'X-MBX-APIKEY': apiKey } });
    const data = await r.json();
    return res.status(200).json(data);
  } catch (e) {
    return res.status(500).json({ code: '500', message: e.message, data: [] });
  }
};
