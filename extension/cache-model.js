/* Bounded storage model. Only the service worker persists these records. */
(function (root) {
  'use strict';

  const MAX_AGE = 120 * 86400000;
  const MAX_RECORDS = 600;
  const MAX_HISTORY = 8;
  const MAX_TERMS = 100;
  const statuses = new Set(['graded', 'pending', 'submitted', 'not-submitted', 'upcoming']);
  const id = value => typeof value === 'string' && /^[\w.%~:-]{1,160}$/.test(value) ? value : null;
  const label = value => typeof value === 'string' ? value.trim().slice(0, 180) || null : null;
  const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)
    && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const score = value => Number.isFinite(value?.earned) && Number.isFinite(value?.possible)
    && value.possible > 0 ? { earned: value.earned, possible: value.possible } : null;
  const terms = value => [...new Set((typeof value === 'string' ? value.slice(0, 40000) : '')
    .normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,32}/gu) || [])].slice(0, MAX_TERMS);

  async function digest(value) {
    const bytes = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function metadata(value) {
    return {
      name: label(value.name), status: statuses.has(value.status) ? value.status : null,
      dueAt: date(value.dueAt), availableAt: date(value.availableAt),
      submittedAt: date(value.submittedAt), gradedAt: date(value.gradedAt), score: score(value.score)
    };
  }

  function records(snapshot, route, student) {
    const entries = [];
    const course = snapshot.course;
    const courseId = route.type === 'course' ? id(route.id) : id(course?.id);
    if (courseId && course && (course.name || course.code || course.term)) {
      entries.push({
        student, kind: 'course', id: courseId,
        metadata: { name: label(course.name), code: label(course.code), term: label(course.term?.label) }
      });
    }
    if (route.type === 'course') {
      for (const assessment of (Array.isArray(snapshot.assessments) ? snapshot.assessments : []).slice(0, 250)) {
        const assessmentId = id(assessment?.id);
        if (assessmentId) entries.push({
          student, kind: 'assessment', id: assessmentId, courseId, metadata: metadata(assessment)
        });
      }
    }
    if (route.type === 'assessment' && id(route.id) && snapshot.assessment) {
      const assessment = snapshot.assessment;
      entries.push({
        student, kind: 'assessment', id: route.id, courseId, metadata: metadata(assessment),
        questions: (Array.isArray(assessment.questions) ? assessment.questions : []).slice(0, 60)
          .flatMap(question => {
            const key = id(question?.id) || label(question?.name)?.toLowerCase();
            const marks = score(question?.score);
            return key && marks ? [{ key, name: label(question.name), ...marks }] : [];
          }),
        feedbackKeys: Array.isArray(snapshot.feedbackKeys)
          ? [...new Set(snapshot.feedbackKeys.slice(0, MAX_TERMS).filter(key => /^[a-f0-9]{64}$/.test(key)))]
            .map(key => student + ':' + key) : []
      });
    }
    return [...new Map(entries.map(entry => [entry.kind + ':' + entry.id, entry])).values()];
  }

  function merge(previous, next, now) {
    const stale = !previous || previous.updatedAt < now - MAX_AGE;
    const existing = stale ? null : previous;
    const history = new Map((existing?.history || []).map(question => [
      question.key, { ...question, grades: question.grades.filter(grade => grade.at >= now - MAX_AGE) }
    ]).filter(([, question]) => question.grades.length));
    for (const { key, name, earned, possible } of next.questions || []) {
      const question = history.get(key) || { key, name, grades: [] };
      const latest = question.grades.at(-1);
      if (!latest || latest.earned !== earned || latest.possible !== possible) {
        question.grades.push({ earned, possible, at: now });
      }
      question.grades = question.grades.slice(-MAX_HISTORY);
      history.delete(key);
      history.set(key, question);
    }
    const { questions, metadata: incoming, ...record } = next;
    const metadata = { ...existing?.metadata, ...Object.fromEntries(Object.entries(incoming).filter(([, value]) => value !== null)) };
    if (['pending', 'upcoming', 'not-submitted'].includes(incoming.status) && !incoming.score) metadata.score = null;
    return {
      ...existing, ...record, courseId: record.courseId || existing?.courseId || null,
      metadata,
      history: [...history.values()].slice(-60), updatedAt: now
    };
  }

  root.CBFCacheModel = { MAX_AGE, MAX_RECORDS, terms, digest, records, merge };
})(globalThis);
