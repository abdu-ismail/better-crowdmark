const test=require('node:test'),assert=require('node:assert/strict');
require('../extension/common.js');require('../extension/zip.js');
test('assessment URLs restricted to Crowdmark student assessment route',()=>{
 assert.equal(CBFCommon.assessmentURL('/student/assessments/test?x=y'),'https://app.crowdmark.com/student/assessments/test');
 for(const url of ['https://example.com/student/assessments/test','https://app.crowdmark.com/student/courses/test','https://app.crowdmark.com/student/assessments/test/edit'])assert.equal(CBFCommon.assessmentURL(url),null);
});
test('deduplicate and sanitize filenames',()=>assert.deepEqual(CBFCommon.uniqueNames([{name:'A/B'},{name:'A-B'},{name:'a-b'}]).map(x=>x.name),['A-B','A-B (2)','a-b (3)']));
test('study tools recognize native student routes and decline other pages', () => {
  const app = 'https://app.crowdmark.com';
  assert.deepEqual(CBFCommon.studyRoute(app + '/student/courses/?term=recent'),
    { type: 'index', url: app + '/student/courses' });
  assert.equal(CBFCommon.studyRoute(app + '/student').type, 'index');
  assert.equal(CBFCommon.studyRoute(app + '/student/courses/practice').type, 'course');
  assert.equal(CBFCommon.studyRoute(app + '/student/assessments/quiz').type, 'assessment');
  assert.equal(CBFCommon.studyRoute(app + '/instructor/courses/practice'), null);
  assert.equal(CBFCommon.studyRoute('https://example.com/student/courses'), null);
});
test('correction key is stable and does not contain comment body',()=>{const p={question:'Q1',number:1},c={text:'private feedback'};const key=CBFCommon.commentKey('url',p,c,0);assert.equal(key,CBFCommon.commentKey('url',p,c,0));assert.notEqual(key,CBFCommon.commentKey('url',p,c,1));assert.ok(!key.includes(c.text));});
test('ZIP headers, CRC and local data',async()=>{
 const data=Buffer.from('123456789');assert.equal(CBFZip.crc32(data),0xcbf43926);
 const b=Buffer.from(await CBFZip.zip([{name:'A.pdf',data}]).arrayBuffer());
 assert.equal(b.readUInt32LE(0),0x04034b50);assert.equal(b.readUInt32LE(14),0xcbf43926);assert.equal(b.subarray(35,44).toString(),'123456789');assert.equal(b.readUInt32LE(b.length-22),0x06054b50);assert.equal(b.readUInt16LE(b.length-12),1);
});

test('bulk ZIP yields between checksum chunks and matches the standard archive', async () => {
 const files = [{ name: 'A.pdf', data: new Uint8Array(2_010_000).fill(88) },
   { name: 'export-report.txt', data: new TextEncoder().encode('Skipped a submission') }];
 let yields = 0;
 const archive = await CBFZip.zipAsync(files, async () => { yields++; });
 assert.ok(yields >= 5);
 assert.deepEqual(new Uint8Array(await archive.arrayBuffer()), new Uint8Array(await CBFZip.zip(files).arrayBuffer()));
});

test('bulk export accepts SPA navigation while restricting origin and routes',()=>{
 const sender={origin:'https://app.crowdmark.com',url:'https://app.crowdmark.com/student/courses',frameId:0,tab:{id:1}};
 const course='https://app.crowdmark.com/student/courses/macm101';
 const target='https://app.crowdmark.com/student/assessments/quiz-7';
 assert.equal(CBFCommon.bulkTarget(sender,course,target),target);
 assert.equal(CBFCommon.bulkTarget({...sender,origin:'https://evil.example'},course,target),null);
 assert.equal(CBFCommon.bulkTarget({...sender,frameId:2},course,target),null);
 assert.equal(CBFCommon.bulkTarget(sender,'https://app.crowdmark.com/student/courses',target),null);
 assert.equal(CBFCommon.bulkTarget(sender,course,'https://evil.example/student/assessments/test'),null);
});

test('Crowdmark image assets allow assignment and exam path formats without external hosts',()=>{
 for(const path of ['/assignments/123/exam_pages/abc','/exams/123/pages/abc','/pages/abc.png'])assert.equal(CBFCommon.assetURL('https://assets.crowdmark.com'+path),'https://assets.crowdmark.com'+path);
 for(const url of ['https://example.com/a.png','https://assets.crowdmark.com.evil.example/a.png','http://assets.crowdmark.com/a.png','https://user@assets.crowdmark.com/a.png'])assert.equal(CBFCommon.assetURL(url),null);
});
test('image download checks raster signatures independently of content type',()=>{
 assert.equal(CBFCommon.rasterMime(Uint8Array.of(255,216,255)),'image/jpeg');
 assert.equal(CBFCommon.rasterMime(Uint8Array.of(137,80,78,71)),'image/png');
 assert.equal(CBFCommon.rasterMime(new TextEncoder().encode('<html>')) ,null);
});

test('retries transient Chromium tab editing locks, not unrelated failures',async()=>{
 let calls=0;const waits=[];const result=await CBFCommon.retryTabEdit(async()=>{if(++calls<3)throw Error('Tabs cannot be edited right now (user may be dragging a tab).');return 42;},async ms=>waits.push(ms));
 assert.equal(result,42);assert.deepEqual(waits,[250,500]);
 await assert.rejects(CBFCommon.retryTabEdit(async()=>{throw Error('Permission denied');},async()=>{throw Error('unexpected retry');}),/Permission denied/);
});
