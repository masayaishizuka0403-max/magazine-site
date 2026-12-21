'use strict';
const MIN_WIDTH = 480, MIN_HEIGHT = 640, QUALITY_VERSION = 1;
function dimensions(b, contentType) {
  if (!Buffer.isBuffer(b)) return null;
  const valid=(width,height)=>Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<65536&&height<65536?{width,height}:null;
  if (contentType==='image/png' && b.length>=33 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && b.toString('ascii',12,16)==='IHDR') {
    return valid(b.readUInt32BE(16),b.readUInt32BE(20));
  }
  if (contentType==='image/gif' && b.length>=13 && /^GIF8[79]a$/.test(b.toString('ascii',0,6))) {
    return valid(b.readUInt16LE(6),b.readUInt16LE(8));
  }
  if (contentType==='image/jpeg' && b.length>=11 && b.readUInt16BE(0)===0xffd8) {
    for (let p=2;p+4<b.length;) {
      if (b[p++]!==0xff) return null;
      while (b[p]===0xff) p++;
      const marker=b[p++];
      if (marker===0xd9||marker===0xda) break;
      if (marker===0x01||(marker>=0xd0&&marker<=0xd7)) continue;
      if (p+2>b.length) break;
      const length=b.readUInt16BE(p);
      if (length<2||p+length>b.length) break;
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&length>=8) {
        return valid(b.readUInt16BE(p+5),b.readUInt16BE(p+3));
      }
      p+=length;
    }
  }
  if (contentType==='image/webp' && b.length>=25 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP') {
    const chunk=b.toString('ascii',12,16),len=b.readUInt32LE(16);
    if (len+20>b.length) return null;
    if (chunk==='VP8X'&&len>=10) return valid(b.readUIntLE(24,3)+1,b.readUIntLE(27,3)+1);
    if (chunk==='VP8L'&&len>=5&&b[20]===0x2f) {
      const bits=b.readUInt32LE(21);
      return valid((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1);
    }
    if (chunk==='VP8 '&&len>=10&&b[23]===0x9d&&b[24]===0x01&&b[25]===0x2a) return valid(b.readUInt16LE(26)&0x3fff,b.readUInt16LE(28)&0x3fff);
  }
  if (contentType==='image/avif' && b.length>=16 && b.toString('ascii',4,8)==='ftyp' && /avif|avis/.test(b.toString('ascii',8,Math.min(b.length,b.readUInt32BE(0))))) {
    let at=0,largest=null;
    // The AVIF spatial extent full-box has a 12-byte payload. Inspect only valid rectangular extents.
    while ((at=b.indexOf('ispe',at+4,'ascii'))>=4 && at+16<=b.length) {
      if (b.readUInt32BE(at-4)!==20||b.readUInt32BE(at+4)!==0) continue;
      const item=valid(b.readUInt32BE(at+8),b.readUInt32BE(at+12));
      if (item && (!largest||item.width*item.height>largest.width*largest.height)) largest=item;
    }
    return largest;
  }
  return null;
}
function coverQuality(b,type) {
  const dim=dimensions(b,type);
  if (!dim) return {ok:false,error:'表紙画像のピクセル寸法を確認できません'};
  if (dim.width<MIN_WIDTH||dim.height<MIN_HEIGHT) return {...dim,ok:false,error:`高解像度の表紙が未取得（元画像：${dim.width}×${dim.height}px）`};
  if (dim.width/dim.height<0.45||dim.width/dim.height>0.95) return {...dim,ok:false,error:'縦長の表紙画像ではありません'};
  return {...dim,ok:true};
}
module.exports={dimensions,coverQuality,MIN_WIDTH,MIN_HEIGHT,QUALITY_VERSION};
