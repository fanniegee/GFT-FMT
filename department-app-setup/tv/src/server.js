const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(express.json());
app.get('/app-worker.js', (_req, res) => res.set({'Cache-Control':'no-store','Service-Worker-Allowed':'/'}).sendFile(path.join(__dirname, '../public/app-worker.js')));
app.use('/api/gft-tv', async (req, res) => {
  const apiOrigin = String(process.env.GFT_FMT_API_ORIGIN || 'https://gft-fmt.onrender.com').replace(/\/$/, '');
  try {
    const target = new URL(req.originalUrl, apiOrigin);
    if (target.origin !== new URL(apiOrigin).origin || !target.pathname.startsWith('/api/gft-tv/')) return res.sendStatus(400);
    const headers = new Headers();
    for (const name of ['accept','content-type','cookie']) if (req.headers[name]) headers.set(name, req.headers[name]);
    const init = { method:req.method, headers, redirect:'manual' };
    if (!['GET','HEAD'].includes(req.method)) init.body = JSON.stringify(req.body || {});
    const upstream = await fetch(target, init);
    for (const name of ['content-type','cache-control','content-disposition','x-content-type-options','accept-ranges','content-length']) {
      const value=upstream.headers.get(name); if(value)res.setHeader(name,value);
    }
    const cookies=upstream.headers.getSetCookie?.();
    if(cookies?.length)res.setHeader('set-cookie',cookies);
    res.status(upstream.status);
    if(!upstream.body)return res.end();
    const { Readable }=require('stream');
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    console.error('GFT.TV account API proxy:',error.name);
    res.status(503).json({ok:false,error:'GFT.TV account services are temporarily unavailable.'});
  }
});
app.use(express.static(path.join(__dirname, '../public')));

app.get('/api/health', (req, res) => {
  res.json({
    service: 'GFT.TV',
    status: 'running'
  });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/gft-tv.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`GFT.TV server running on port ${PORT}`);
});
