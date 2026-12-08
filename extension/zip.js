// Uncompressed ZIP writer, UTF-8 names, CRC-32 checksums.
(function(root){
  const table=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?(0xedb88320^(i>>>1)):i>>>1;return i>>>0;});
  function checksumPart(bytes, crc, start, end) {
    for (let i = start; i < end; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return crc;
  }
  function crc32(bytes) { return (checksumPart(bytes, 0xffffffff, 0, bytes.length) ^ 0xffffffff) >>> 0; }
  async function zipAsync(files, yieldTask = () => new Promise(resolve => setTimeout(resolve, 0))) {
    const checksums = [];
    await yieldTask();
    for (const { data } of files) {
      let crc = 0xffffffff;
      for (let offset = 0; offset < data.length; offset += 1e6) {
        crc = checksumPart(data, crc, offset, Math.min(offset + 1e6, data.length));
        if (offset + 1e6 < data.length) await yieldTask();
      }
      checksums.push((crc ^ 0xffffffff) >>> 0);
      await yieldTask();
    }
    return zip(files, checksums);
  }
  function zip(files, checksums){
    const local=[],central=[];let offset=0,centralSize=0;
    if(files.length>65535)throw Error('Too many files');
    const encode=new TextEncoder();
    const header=(len)=>{const bytes=new Uint8Array(len);return [bytes,new DataView(bytes.buffer)];};
    for(const [index,f] of files.entries()){
      const name=encode.encode(f.name),data=f.data,crc=checksums?.[index] ?? crc32(data);
      if(offset+data.length>0xffffffff)throw Error('ZIP exceeds 4 GB');
      const [l,v]=header(30);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
      const [c,w]=header(46);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);
      local.push(l,name,data);central.push(c,name);offset+=l.length+name.length+data.length;centralSize+=c.length+name.length;
    }
    const [e,v]=header(22);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
    return new Blob([...local,...central,e],{type:'application/zip'});
  }
  root.CBFZip={zip,zipAsync,crc32};
})(globalThis);
