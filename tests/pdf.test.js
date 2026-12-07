const test=require('node:test');
const assert=require('node:assert/strict');
require('../extension/pdf.js');
test('PDF page count and xref offsets',async()=>{
  const blob=CBFPDF.buildPDF([{width:100,height:200,jpeg:new Uint8Array([255,216,255,217])},{width:200,height:100,jpeg:new Uint8Array([255,216,255,217])}]);
  const bytes=Buffer.from(await blob.arrayBuffer());
  const s=bytes.toString('latin1');
  assert.match(s,/\/Count 2/);
  assert.match(s,/\/MediaBox \[0 0 612 1224\.000\]/);
  const offset=Number(s.match(/startxref\n(\d+)/)[1]);
  assert.equal(s.slice(offset,offset+4),'xref');
  const rows=s.slice(offset).split('\n').slice(3,11);
  rows.forEach((row,i)=>assert.equal(s.slice(Number(row.slice(0,10))).split('\n')[0],(i+1)+' 0 obj'));
});
test('reject empty export',()=>assert.throws(()=>CBFPDF.buildPDF([])));
