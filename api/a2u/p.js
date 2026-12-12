// CORS wrapper so the registered Testnet domain can call the payout API.
const handler = require('./payout');
module.exports = async function (req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://elwansh-test.vercel.app');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') return res.status(204).end();
  return handler(req, res);
};
