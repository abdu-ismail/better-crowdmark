const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const fixtures=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/crowdmark-anonymized.json'),'utf8'));

function splitGroups(selector){
  const groups=[];let part='',depth=0,quote='';
  for(const char of selector){
    if(quote){part+=char;if(char===quote)quote='';continue;}
    if(char==='"'||char==="'"){quote=char;part+=char;continue;}
    if(char==='[')depth++;if(char===']')depth--;
    if(char===','&&depth===0){groups.push(part.trim());part='';}else part+=char;
  }
  if(part.trim())groups.push(part.trim());return groups;
}
function matchCompound(node,compound){
  const tag=compound.match(/^([A-Za-z][\w-]*|\*)/)?.[1];
  if(tag&&tag!=='*'&&node.tagName!==tag.toUpperCase())return false;
  const attrs=[...compound.matchAll(/\[([^\]]+)\]/g)];
  for(const [,expression] of attrs){
    const match=expression.match(/^([\w:-]+)\s*(\*=|=)?\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))?\s*(i)?$/i);
    if(!match)return false;
    const [,name,operator,doubleQuoted,singleQuoted,bare,insensitive]=match;
    const actual=node.getAttribute(name);if(actual===null)return false;
    if(operator){const expected=doubleQuoted??singleQuoted??bare??'';const a=insensitive?actual.toLowerCase():actual,b=insensitive?expected.toLowerCase():expected;
      if(operator==='='&&a!==b)return false;if(operator==='*='&&!a.includes(b))return false;}
  }
  for(const [,name] of compound.matchAll(/\.([\w-]+)/g))if(!node.className.split(/\s+/).includes(name))return false;
  for(const [,name] of compound.matchAll(/#([\w-]+)/g))if(node.getAttribute('id')!==name)return false;
  return true;
}
function splitParts(selector){
  const parts=[];let part='',depth=0,quote='';
  for(const char of selector.trim()){
    if(quote){part+=char;if(char===quote)quote='';continue;}
    if(char==='"'||char==="'"){quote=char;part+=char;continue;}
    if(char==='[')depth++;if(char===']')depth--;
    if(/\s/.test(char)&&depth===0){if(part.trim())parts.push(part.trim());part='';}
    else part+=char;
  }
  if(part.trim())parts.push(part.trim());return parts;
}
function matchesSelector(node,selector){
  const parts=splitParts(selector);let current=node;
  if(!matchCompound(current,parts[parts.length-1]))return false;
  for(let i=parts.length-2;i>=0;i--){current=current.parentElement;while(current&&!matchCompound(current,parts[i]))current=current.parentElement;if(!current)return false;}
  return true;
}
function toSpec(node){return {tag:node.tagName.toLowerCase(),attrs:{...node.attrs},text:node.ownText,children:node.children.map(toSpec)};}
function makeNode(spec,parent=null){
  const node={
    tagName:(spec.tag||'div').toUpperCase(),attrs:spec.attrs||{},ownText:spec.text||'',parentElement:parent,children:[],
    getAttribute(name){return Object.hasOwn(this.attrs,name)?String(this.attrs[name]):null;},
    get textContent(){return [this.ownText,...this.children.map(child=>child.textContent)].filter(Boolean).join(' ');},
    get innerText(){return this.hidden||this.getAttribute('aria-hidden')==='true'?'':[this.ownText,...this.children.map(child=>child.innerText)].filter(Boolean).join(' ');},
    cloneNode(deep){return makeNode({tag:this.tagName.toLowerCase(),attrs:{...this.attrs},text:this.ownText,children:deep?this.children.map(toSpec):[]});},
    remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(child=>child!==this);},
    get className(){return this.getAttribute('class')||'';},
    get href(){return this.getAttribute('href')||'';},
    get src(){return this.getAttribute('src')||'';},
    get currentSrc(){return this.src;},
    get alt(){return this.getAttribute('alt')||'';},
    get width(){return this.getAttribute('width');},
    get height(){return this.getAttribute('height');},
    get hidden(){return this.attrs.hidden!==undefined;},
    getClientRects(){return this.hidden||this.getAttribute('aria-hidden')==='true'?[]:[{}];},
    querySelectorAll(selector){const results=[];const visit=parent=>{for(const child of parent.children){if(splitGroups(selector).some(group=>matchesSelector(child,group)))results.push(child);visit(child);}};visit(this);return results;},
    matches(selector){return splitGroups(selector).some(group=>matchesSelector(this,group));},
    closest(selector){return this.matches(selector)?this:this.parentElement?.closest(selector)||null;}
  };
  node.children=(spec.children||[]).map(child=>makeNode(child,node));
  Object.defineProperty(node, 'nextElementSibling', { get() {
    const siblings=parent?.children||[];return siblings[siblings.indexOf(node)+1]||null;
  } });
  return node;
}
function makeDocument(fixture){
  const doc=makeNode(fixture.tree);doc.title=fixture.title;doc.body=doc;
  doc.location={href:fixture.url};return doc;
}
const source=fs.readFileSync(path.join(__dirname,'../extension/extraction.js'),'utf8');
const context=vm.createContext({URL,Date,Map,Set,Array,Object,Number,String,RegExp,JSON,Math,clearTimeout,setTimeout});
vm.runInContext(source,context);
const extract=context.CBFExtract;

test('course fixture yields normalized course, term, assessment dates, status, and score',()=>{
  const result=extract.extract(makeDocument(fixtures.coursePage),fixtures.coursePage.url);
  assert.equal(result.pageType,'course');
  assert.equal(result.course.name,'MATH 150 - Fall 2026');
  assert.equal(result.course.code,'MATH 150');
  assert.deepEqual(JSON.parse(JSON.stringify(result.term)),{season:'Fall',year:2026,label:'Fall 2026'});
  assert.equal(result.assessments.length,1);
  assert.equal(result.assessments[0].id,'quiz-fixture');
  assert.equal(result.assessments[0].name,'Quiz 1');
  assert.equal(result.assessments[0].status,'graded');
  assert.equal(result.assessments[0].dueAt,'2026-11-20T23:59:00.000Z');
  assert.equal(result.assessments[0].score.earned,8);
  assert.equal(result.assessments[0].score.possible,10);
});

test('cached activity links do not enter the course snapshot', () => {
  const fixture = fixtures.coursePage;
  const doc = makeDocument(fixture);
  doc.children.push(makeNode({ tag: 'details', attrs: { id: 'cbf-study', open: '' }, children: [
    { tag: 'a', text: 'Cached copy', attrs: { href: '/student/assessments/quiz-fixture' } },
    { tag: 'a', text: 'Cached elsewhere', attrs: { href: '/student/assessments/other-course' } }
  ] }, doc));
  const result = extract.extract(doc, fixture.url);
  assert.equal(result.assessments.length, 1);
  assert.equal(result.assessments[0].name, 'Quiz 1');
  assert.equal(result.assessments[0].score.earned, 8);
});

test('assessment fixture extracts score, question, feedback, rubric, and accessible page metadata',()=>{
  const result=extract.extract(makeDocument(fixtures.assessmentPage),fixtures.assessmentPage.url);
  const assessment=result.assessment;
  assert.equal(assessment.id,'quiz-fixture');
  assert.equal(assessment.name,'Quiz 1');
  assert.equal(result.course.name,'MATH 150 - Fall 2026');
  assert.equal(result.term.label,'Fall 2026');
  assert.equal(assessment.status,'graded');
  assert.deepEqual(JSON.parse(JSON.stringify(assessment.score)),{earned:8,possible:10,raw:'Score: 8 / 10'});
  assert.equal(assessment.questions[0].id,'question-fixture');
  assert.equal(assessment.questions[0].score.earned,2);
  assert.equal(assessment.feedback[0].text,'State the induction hypothesis.');
  assert.equal(assessment.feedback[0].text.includes('hidden fixture-only text'),false);
  assert.equal(assessment.feedback[0].authorRole,'ta');
  assert.equal(assessment.rubric[0].criterion,'Proof structure');
  assert.equal(assessment.rubric[0].score.possible,3);
  assert.equal(assessment.submissionPages[0].image.url,'https://assets.crowdmark.com/pages/page-fixture.jpg');
  assert.equal(assessment.submissionPages[0].annotations.types[0],'freeform');
  assert.equal(result.availability.annotatedSubmissionImages,true);
});

test('score and term normalization reject ambiguous or invalid values',()=>{
  assert.equal(extract.parseScore('Awaiting grade'),null);
  assert.equal(extract.parseScore('Score: 4 / 0'),null);
  assert.equal(extract.gradingStatus('Not submitted'),'not-submitted');
  assert.equal(extract.gradingStatus('Awaiting feedback'),'pending');
  assert.deepEqual(JSON.parse(JSON.stringify(extract.parseScore('4 / 5'))),{earned:4,possible:5,raw:'4 / 5'});
  assert.equal(extract.termFrom('Course page'),null);
  assert.equal(extract.route('https://example.com/student/assessments/x').type,'unknown');
});

test('ungraded export reads ordered submitted review images and excludes draft previews', () => {
  const url = 'https://app.crowdmark.com/student/assessments/ungraded-fixture';
  const preview = page => ({ tag: 'div', attrs: { class: 'submitted-page submitted-page--image' }, children: [
    { tag: 'img', attrs: { alt: `Page ${page} of student work`,
      src: `https://assets.crowdmark.com/assignments/fixture/pages/${page}?signature=synthetic` } }
  ] });
  const doc = makeDocument({ url, tree: { tag: 'main', children: [
    { tag: 'h1', text: 'Practice' },
    { tag: 'div', attrs: { class: 'assigned-submit__submission-review' }, children: [
      { tag: 'div', attrs: { class: 'assigned-submit__question' }, children: [preview(1), preview(2)] }
    ] },
    { tag: 'div', attrs: { class: 'other-preview' }, children: [preview(3)] }
  ] } });
  const result = extract.extract(doc, url);
  assert.equal(result.assessment.score, null);
  assert.deepEqual(Array.from(result.assessment.submissionPages, page => page.image.url), [
    'https://assets.crowdmark.com/assignments/fixture/pages/1',
    'https://assets.crowdmark.com/assignments/fixture/pages/2'
  ]);
});

test('question review accepts only explicit visible deductions or comparable marks', () => {
  const url = 'https://app.crowdmark.com/student/assessments/review-fixture';
  const question = (id, earned, fields) => ({
    tag: 'div', attrs: { class: 'page__question-anchor', 'data-question-id': id }, children: [
      { tag: 'span', attrs: { class: 'cm-label' }, text: id },
      { tag: 'span', attrs: { class: 'cm-points' }, text: earned },
      ...fields
    ]
  });
  const doc = makeDocument({ url, tree: { tag: 'main', children: [
    question('known-max', '2', [{ tag: 'span', attrs: { class: 'question-maximum' }, text: '5 points' }]),
    question('hidden-max', '2', [{ tag: 'span', attrs: { class: 'question-maximum', hidden: '' }, text: '5 points' }]),
    question('explicit-loss', '', [{ tag: 'span', attrs: { class: 'question-deduction' }, text: '1 point deducted' }]),
    question('comment-only', '2', [{ tag: 'span', attrs: { class: 'comment__preview-points' }, text: '3 points deducted' }])
  ] } });
  const deductions = extract.reviewQuestions(doc).filter(item => item.pointsLost > 0);
  assert.deepEqual(Array.from(deductions, item => [item.key, item.pointsLost]), [['id:known-max', 3], ['id:explicit-loss', 1]]);
  assert.equal(deductions[0].anchor.getAttribute('data-question-id'), 'known-max');
});

test('missing student-visible fields return warnings instead of throwing',()=>{
  const empty={title:'Crowdmark',url:'https://app.crowdmark.com/student/assessments/empty',tree:{tag:'main',children:[{tag:'h1',text:'Assessment'}]}};
  const result=extract.extract(makeDocument(empty),empty.url);
  assert.equal(result.assessment.score,null);
  assert.deepEqual(JSON.parse(JSON.stringify(result.warnings)),['no-submission-pages-found','overall-score-unavailable','visible-feedback-unavailable','visible-rubric-unavailable']);
});

test('observer re-extracts asynchronous course updates and ignores extension-only changes',async()=>{
  let observer;
  context.MutationObserver=class{
    constructor(callback){this.callback=callback;observer=this;}
    observe(){}
    disconnect(){}
  };
  const doc=makeDocument(fixtures.coursePage),seen=[];
  context.location={href:fixtures.coursePage.url};
  const stop=extract.observe(result=>seen.push(result),{document:doc,debounceMs:1,ignoreMutation:mutation=>mutation.extensionOnly===true});
  assert.equal(seen.length,1);
  const next=makeNode({tag:'article',attrs:{'data-testid':'assessment-card'},children:[
    {tag:'a',attrs:{href:'https://app.crowdmark.com/student/assessments/quiz-two'},text:'Quiz 2'}
  ]},doc);
  doc.children.push(next);
  observer.callback([{target:doc}]);
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(seen.length,2);
  assert.equal(seen[1].assessments.length,2);
  observer.callback([{target:doc,extensionOnly:true}]);
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(seen.length,2);
  stop();
});

test('SPA navigation waits for the new course view and then observes a grade release', async () => {
  let mutation;
  context.MutationObserver = class {
    constructor(callback) { mutation = callback; }
    observe() {}
    disconnect() {}
  };
  const original = fixtures.coursePage.url;
  const target = 'https://app.crowdmark.com/student/courses/next-course';
  const doc = makeDocument(fixtures.coursePage), seen = [];
  context.location = { href: original };
  const stop = extract.observe(data => seen.push(data), { document: doc, debounceMs: 1 });
  const flush = async () => {
    mutation([{ target: doc }]);
    await new Promise(resolve => setTimeout(resolve, 10));
  };
  try {
    context.location.href = target;
    await flush();
    assert.deepEqual(seen.map(data => data.url), [original]);
    const changed = { tag: 'h1', text: 'Next course' };
    const link = { tag: 'a', text: 'Next quiz', attrs: { href: '/student/assessments/next' } };
    const score = { tag: 'span', text: '', attrs: { 'data-testid': 'assessment-score' } };
    const status = { tag: 'span', text: 'Pending review', attrs: { 'data-testid': 'assessment-status' } };
    doc.children = [makeNode(changed, doc), makeNode({ tag: 'article', children: [link, score, status] }, doc)];
    await flush();
    assert.equal(seen[1].url, target);
    assert.equal(seen[1].assessments[0].status, 'pending');
    doc.children[1].children[1].ownText = '8 / 10';
    doc.children[1].children[2].ownText = 'Graded';
    await flush();
    assert.equal(seen[2].assessments[0].status, 'graded');
    assert.equal(seen[2].assessments[0].score.earned, 8);
  } finally { stop(); }
});

test('graded assessment reads Crowdmark’s visible total points beside the percentage', () => {
  const url = 'https://app.crowdmark.com/student/assessments/graded-fixture';
  const points = { tag: 'span', attrs: { class: 'total-score__total-points' }, text: '( 7.5 / 12 )' };
  const fixture = {
    url, title: 'Graded fixture',
    tree: { tag: 'main', children: [
      { tag: 'h1', text: 'Practice assignment' },
      { attrs: { class: 'total-score__score-breakdown' }, children: [
        { tag: 'span', attrs: { class: 'total-score__score-percentage' }, text: '63%' }, points
      ] }
    ] }
  };
  const grade = extract.extract(makeDocument(fixture), url).assessment;
  assert.equal(grade.status, 'graded');
  assert.equal(grade.score.earned, 7.5);
  assert.equal(grade.score.possible, 12);
  points.attrs.hidden = '';
  assert.equal(extract.extract(makeDocument(fixture), url).assessment.score, null);
});

test('native Courses index collects distinct visible course links and excludes sidebar or hidden courses', () => {
  const url = 'https://app.crowdmark.com/student/courses';
  const a = { tag: 'a', text: 'STAT 101 Fall 2026', attrs: { href: '/student/courses/visible' } };
  const fixture = { url, tree: { children: [
    { tag: 'nav', children: [{ tag: 'a', text: 'Sidebar course', attrs: { href: '/student/courses/sidebar' } }] },
    { tag: 'main', children: [a, a, { attrs: { 'aria-hidden': 'true' }, children: [
      { tag: 'a', text: 'Hidden course', attrs: { href: '/student/courses/hidden' } }
    ] }] }
  ] } };
  const result = extract.extract(makeDocument(fixture), url);
  assert.equal(result.pageType, 'index');
  assert.deepEqual(Array.from(result.courses, course => course.id), ['visible']);
  assert.equal(result.courses[0].term.label, 'Fall 2026');
});

test('native course row exposes a released percentage without inventing a point total', () => {
  const url = 'https://app.crowdmark.com/student/courses/course';
  const result = extract.extract(makeDocument({ url, tree: { tag: 'main', children: [
    { tag: 'h1', text: 'Sample course' },
    { tag: 'table', children: [
      { tag: 'thead', children: [{ tag: 'tr', children: ['Assessment', 'Status', 'Score'].map(text => ({ tag: 'th', text })) }] },
      { tag: 'tbody', children: [{ tag: 'tr', children: [
        { tag: 'td', children: [{ tag: 'a', text: 'Practice 1', attrs: { href: '/student/assessments/practice' } }] },
        { tag: 'td', children: [{ tag: 'span', text: 'Graded', attrs: { class: 'assessment-status is-graded' } }] },
        { tag: 'td', children: [{ tag: 'strong', text: '70.5%' }] }
      ] }] }
    ] }
  ] } }), url);
  assert.equal(result.assessments[0].status, 'graded');
  assert.equal(result.assessments[0].percentage, 70.5);
  assert.equal(result.assessments[0].score, null);
});

test('native graded course rows capture success-text percentages without a labelled score column', () => {
  const url = 'https://app.crowdmark.com/student/courses/course';
  const percentage = (text, hidden = false) => ({ tag: 'strong', text, attrs: {
    class: 'u-success-text', ...(hidden ? { hidden: '' } : {})
  } });
  const row = (id, status, grades) => ({ tag: 'tr', children: [
    { tag: 'td', children: [{ tag: 'a', text: id, attrs: { href: '/student/assessments/' + id } }] },
    { tag: 'td', children: [{ tag: 'span', text: status === 'graded' ? 'Returned' : 'Awaiting feedback',
      attrs: { class: 'assessment-status is-' + status } }] },
    { tag: 'td', children: grades }
  ] });
  const fixture = { url, tree: { tag: 'main', children: [
    { tag: 'h1', text: 'Sample course' },
    { tag: 'table', children: [{ tag: 'tbody', children: [
      row('returned', 'graded', [percentage('37.5%'), percentage('90%', true)]),
      row('zero', 'graded', [percentage('0%')]),
      row('awaiting', 'pending', [percentage('75%')]),
      row('ambiguous', 'graded', [percentage('40%'), percentage('60%')])
    ] }] }
  ] } };
  const { assessments } = extract.extract(makeDocument(fixture), url);
  assert.deepEqual(Array.from(assessments, item => [item.id, item.percentage, item.score]), [
    ['returned', 37.5, null], ['zero', 0, null], ['awaiting', null, null], ['ambiguous', null, null]
  ]);
});

test('native question anchors, multiple pages, text-only questions, and hidden marks stay distinct', () => {
  const url = 'https://app.crowdmark.com/student/assessments/mixed';
  const image = { tag: 'img', attrs: { alt: 'Page of student work', src: 'https://assets.crowdmark.com/mock.jpg?fixture=1' } };
  const page = (children = []) => ({ attrs: { class: 'score-view__page' }, children: [image, ...children] });
  const result = extract.extract(makeDocument({ url, tree: { tag: 'main', children: [
    { tag: 'h1', text: 'Mixed questions' },
    { tag: 'dl', children: [{ tag: 'dt', text: 'Overall score' }, { tag: 'dd', text: '5 / 10', attrs: { hidden: '' } }] },
    { attrs: { class: 'score-view__page-container' }, children: [
      { attrs: { class: 'page__question-anchor has-score' }, children: [
        { tag: 'span', text: 'Question 1', attrs: { class: 'cm-label' } },
        { tag: 'span', text: '2.5', attrs: { class: 'cm-points' } }
      ] },
      page([{ attrs: { class: 'cm-comment', 'data-testid': 'comment' }, children: [
        { tag: 'span', text: 'Visible feedback.', attrs: { 'data-testid': 'comment-text' } }
      ] }]), page()
    ] },
    { attrs: { 'data-question-id': 'text-q' }, children: [{ tag: 'h2', text: 'Text response' },
      { text: '3 / 4', attrs: { 'data-testid': 'question-score' } }] }
  ] } }), url).assessment;
  assert.equal(result.score, null);
  assert.deepEqual(Array.from(result.submissionPages, page => page.pageNumber), [1, 2]);
  assert.deepEqual(Array.from(result.questions, question => [question.name, question.score.earned, question.score.possible]),
    [['Question 1', 2.5, null], ['Text response', 3, 4]]);
  assert.deepEqual(Array.from(result.feedback, comment => comment.text), ['Visible feedback.']);
});
