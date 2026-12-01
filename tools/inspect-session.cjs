const fs = require('fs');
const z = require('zlib');

const file = process.argv[2];
let buf = '';
fs.createReadStream(file)
  .pipe(z.createZstdDecompress())
  .on('data', (d) => { buf += d.toString('utf8'); })
  .on('end', () => {
    const lines = buf.split('\n').filter(Boolean);
    console.log('bytes', buf.length, 'lines', lines.length);
    const types = new Set();
    const titleLines = [];
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        types.add(obj.type || '?');
        if (/title/i.test(line)) titleLines.push(line.slice(0, 500));
      } catch { types.add('bad-json'); }
    }
    console.log('types:', [...types].slice(0, 30).join(','));
    console.log('title-ish lines:', titleLines.length);
    titleLines.slice(-3).forEach((l) => console.log(l));
    // 第一条 user 消息，用于判断标题是否可从内容推导
    const firstUser = lines.find((l) => l.includes('"role":"user"'));
    if (firstUser) console.log('first user:', firstUser.slice(0, 400));
  })
  .on('error', (e) => console.error('ERR', e.message));
