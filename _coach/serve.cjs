const {build} = require('./build.cjs');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const mime = { '.mjs':'text/javascript', '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webmanifest':'application/manifest+json' };
function preview(output) {
  return http.createServer((req,res)=>{
    const url = req.url.split('?')[0];
    const file = url === '/' ? '/index.html' : url;
    if (!/^\/[\w./-]+$/.test(file) || file.includes('..') || !['GET','HEAD'].includes(req.method)) return res.writeHead(404).end();
    const type = mime[path.extname(file)];
    if (!type) return res.writeHead(404).end();
    fs.readFile(path.join(output,file),(err,data)=>{
      if (err) return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'});
      res.end(data);
    });
  });
}
module.exports = {preview};
if (require.main === module) {
  const {output} = build();
  preview(output).listen(4173,'127.0.0.1',()=>console.log('Local demo: http://127.0.0.1:4173/coach.html?demo'));
}
