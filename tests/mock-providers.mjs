// Test-only stand-ins for Termii (SMS) and Google (OAuth token endpoint). NOT shipped to production.
import http from 'node:http'; import fs from 'node:fs';
const sent = []; let lastNonce = null;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
http.createServer((req, res) => {
  let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/sms/send') { const b = JSON.parse(d); sent.push(b); return res.end('{"code":"ok"}'); }
    if (u.pathname === '/siteverify') { const p = new URLSearchParams(d); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ success: p.get('response') === 'good' && p.get('secret') === 'ts-secret' })); }
    if (u.pathname === '/__sent') return res.end(JSON.stringify(sent));
    if (u.pathname === '/__nonce') { lastNonce = u.searchParams.get('n'); return res.end('ok'); }
    if (u.pathname === '/token') {
      const p = new URLSearchParams(d);
      if (!p.get('code_verifier') || p.get('code') !== 'goodcode') { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); }
      const email = p.get('code') && (fs.existsSync(process.env.G_EMAIL_FILE || '/tmp/g_email') ? fs.readFileSync(process.env.G_EMAIL_FILE || '/tmp/g_email','utf8') : 'amaka@example.com');
      const claims = { iss: 'https://accounts.google.com', aud: 'test-client', sub: 'g-' + email, email, email_verified: true, name: 'Amaka Test', picture: 'https://lh3.googleusercontent.com/a/x', exp: Math.floor(Date.now()/1000)+3600, nonce: lastNonce };
      return res.end(JSON.stringify({ id_token: b64({alg:'none'})+'.'+b64(claims)+'.sig' }));
    }
    res.statusCode = 404; res.end('no');
  });
}).listen(9911, () => console.log('mock up'));
