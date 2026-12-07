const test=require('node:test'),assert=require('node:assert/strict');
require('../extension/common.js');require('../extension/zip.js');
test('assessment URLs restricted to Crowdmark student assessment route',()=>{
 assert.equal(CBFCommon.assessmentURL('/student/assessments/test?x=y'),'https://app.crowdmark.com/student/assessments/test');
 for(const url of ['https://example.com/student/assessments/test','https://app.crowdmark.com/student/courses/test','https://app.crowdmark.com/student/assessments/test/edit'])assert.equal(CBFCommon.assessmentURL(url),null);
});
test('deduplicate and sanitize filenames',()=>assert.deepEqual(CBFCommon.uniqueNames([{name:'A/B'},{name:'A-B'},{name:'a-b'}]).map(x=>x.name),['A-B','A-B (2)','a-b (3)']));
test('correction key is stable and does not contain comment body',()=>{const p={question:'Q1',number:1},c={text:'private feedback'};const key=CBFCommon.commentKey('url',p,c,0);assert.equal(key,CBFCommon.commentKey('url',p,c,0));assert.notEqual(key,CBFCommon.commentKey('url',p,c,1));assert.ok(!key.includes(c.text));});
test('ZIP headers, CRC and local data',async()=>{
 const data=Buffer.from('123456789');assert.equal(CBFZip.crc32(data),0xcbf43926);
 const b=Buffer.from(await CBFZip.zip([{name:'A.pdf',data}]).arrayBuffer());
 assert.equal(b.readUInt32LE(0),0x04034b50);assert.equal(b.readUInt32LE(14),0xcbf43926);assert.equal(b.subarray(35,44).toString(),'123456789');assert.equal(b.readUInt32LE(b.length-22),0x06054b50);assert.equal(b.readUInt16LE(b.length-12),1);
});
