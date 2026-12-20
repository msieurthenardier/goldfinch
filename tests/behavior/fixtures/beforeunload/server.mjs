// Fixture server for tests/behavior/beforeunload-navigation.md (Mission 27 Flight 1). Zero deps, port 8768.
//   GET /start   -> plain page (the history entry BEFORE the guarded page)
//   GET /guard   -> arms a `beforeunload` guard (preventDefault + returnValue = ''); #go is a button that sets
//                   location.href = '/dest' (a page-initiated navigation); sets window.__loadId per response
//   GET /dest    -> plain page, sets window.__loadId
//   GET /loads   -> JSON { guard, dest } request counters (the server-side proof that a navigation happened)
//   GET /reset   -> zero the counters
import http from 'node:http';

const HOST = '127.0.0.1';
const PORT = 8768;
let loadId = 0;
const counts = { guard: 0, dest: 0 };

const html = (res, body) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  loadId += 1;
  if (url.pathname === '/start') {
    html(res, `<!doctype html><meta charset="utf-8"><title>start</title><script>window.__loadId=${loadId};</script><h1>start</h1>`);
  } else if (url.pathname === '/guard') {
    counts.guard += 1;
    html(
      res,
      `<!doctype html><meta charset="utf-8"><title>guard</title><script>window.__loadId=${loadId};` +
        `addEventListener('beforeunload',function(e){e.preventDefault();e.returnValue='';});</script>` +
        `<h1 id="area" style="width:300px;height:200px;background:#ddd">guarded page</h1>` +
        `<button id="go" onclick="location.href='/dest'">go</button>`
    );
  } else if (url.pathname === '/dest') {
    counts.dest += 1;
    html(res, `<!doctype html><meta charset="utf-8"><title>dest</title><script>window.__loadId=${loadId};</script><h1>dest</h1>`);
  } else if (url.pathname === '/loads') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(counts));
  } else if (url.pathname === '/reset') {
    counts.guard = 0;
    counts.dest = 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  } else {
    res.writeHead(404);
    res.end();
  }
});
server.listen(PORT, HOST, () => console.log(`beforeunload fixture listening on http://${HOST}:${PORT}`));
