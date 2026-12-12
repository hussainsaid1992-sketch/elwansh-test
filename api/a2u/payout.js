// elwansh Testnet - POST /api/a2u/payout
// Sends a small App-to-User test payment to the Pi user who is signed in.
// Env: PI_SECRET_KEY (Testnet app server key), PI_WALLET_SEED (Testnet app wallet secret seed)
const StellarSdk = require('stellar-sdk');

const PI_API = 'https://api.minepi.com/v2';
const HORIZON = 'https://api.testnet.minepi.com';
const PASSPHRASE = 'Pi Testnet';
const AMOUNT = '0.01';

function safeParse(s) { try { return JSON.parse(s); } catch (e) { return {}; } }
function clean(v) { return (v || '').replace(/[^\x20-\x7E]/g, '').trim(); }

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  const body = typeof req.body === 'string' ? safeParse(req.body) : (req.body || {});
  const accessToken = body.accessToken;
  if (!accessToken) return res.status(400).json({ error: 'Missing accessToken' });

  const key = clean(process.env.PI_SECRET_KEY);
  const seed = clean(process.env.PI_WALLET_SEED);
  if (!key) return res.status(500).json({ error: 'PI_SECRET_KEY is not configured' });
  if (!seed) return res.status(500).json({ error: 'PI_WALLET_SEED is not configured' });

  let step = 'me';
  try {
    // 1. Who is this user (verifies the token with Pi)
    const meR = await fetch(PI_API + '/me', { headers: { Authorization: 'Bearer ' + accessToken } });
    if (!meR.ok) return res.status(401).json({ error: 'Pi did not accept the access token', status: meR.status });
    const me = await meR.json();
    if (!me.uid) return res.status(401).json({ error: 'No uid from Pi' });

    // 2. Create the A2U payment on the Pi backend
    step = 'create';
    const cR = await fetch(PI_API + '/payments', {
      method: 'POST',
      headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment: { amount: Number(AMOUNT), memo: 'elwansh test payout', metadata: { kind: 'a2u-test' }, uid: me.uid } })
    });
    const payment = await cR.json().catch(function () { return {}; });
    if (!cR.ok) return res.status(cR.status).json({ error: 'create failed', detail: payment });
    const identifier = payment.identifier;
    const to = payment.to_address || payment.recipient;
    if (!identifier || !to) return res.status(502).json({ error: 'Unexpected create response', detail: payment });

    // 3. Build, sign and submit the Stellar transaction on Pi Testnet
    step = 'chain';
    const kp = StellarSdk.Keypair.fromSecret(seed);
    const server = new StellarSdk.Server(HORIZON);
    const account = await server.loadAccount(kp.publicKey());
    let fee = '100000';
    try { fee = String(await server.fetchBaseFee()); } catch (e) {}
    const tx = new StellarSdk.TransactionBuilder(account, { fee: fee, networkPassphrase: PASSPHRASE, timebounds: await server.fetchTimebounds(180) })
      .addOperation(StellarSdk.Operation.payment({ destination: to, asset: StellarSdk.Asset.native(), amount: AMOUNT }))
      .addMemo(StellarSdk.Memo.text(identifier))
      .build();
    tx.sign(kp);
    const sub = await server.submitTransaction(tx);
    const txid = sub.hash || sub.id;

    // 4. Tell Pi the payment is done
    step = 'complete';
    const dR = await fetch(PI_API + '/payments/' + encodeURIComponent(identifier) + '/complete', {
      method: 'POST',
      headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ txid: txid })
    });
    const done = await dR.json().catch(function () { return {}; });
    if (!dR.ok) return res.status(dR.status).json({ error: 'complete failed', txid: txid, detail: done });
    console.log('a2u payout completed', JSON.stringify({ identifier: identifier, txid: txid, username: me.username }));
    return res.status(200).json({ ok: true, amount: AMOUNT, txid: txid, identifier: identifier, username: me.username });
  } catch (e) {
    const extras = e && e.response && e.response.data && e.response.data.extras;
    return res.status(500).json({ error: e.message, step: step, extras: extras ? extras.result_codes : null });
  }
};
