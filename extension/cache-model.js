/* Bounded storage model. Only the service worker persists these records. */
(function (root) {
  'use strict';

  const MAX_AGE = 120 * 86400000;
  const MAX_RECORDS = 600;
  const MAX_HISTORY = 8;
  const MAX_TERMS = 100;
  const statuses = new Set(['graded', 'pending', 'submitted', 'not-submitted', 'missing', 'upcoming']);
  const id = value => typeof value === 'string' && /^[\w.%~:-]{1,160}$/.test(value) ? value : null;
  const label = value => typeof value === 'string' ? value.trim().slice(0, 180) || null : null;
  const date = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value)
    && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  const terms = value => [...new Set((typeof value === 'string' ? value.slice(0, 40000) : '')
    .normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,32}/gu) || [])].slice(0, MAX_TERMS);

  async function digest(value) {
    const bytes = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function pointsPercentage(score) {
    if (!Number.isFinite(score?.earned) || !Number.isFinite(score?.possible) || score.possible <= 0) return null;
    const percentage = score.earned / score.possible * 100;
    return Number.isFinite(percentage) ? percentage : null;
  }

  function assignmentGrade(score, publishedPercentage) {
    const fromPoints = pointsPercentage(score);
    return {
      percentage: Number.isFinite(publishedPercentage) ? publishedPercentage : fromPoints,
      weighting: fromPoints === null ? null : { points: score.possible, percentage: fromPoints }
    };
  }

  function questionGrade(score) {
    const percentage = pointsPercentage(score);
    if (percentage !== null) return { percentage };
    return Number.isFinite(score?.earned) && score.possible === null ? { percentage: null, pointsEarned: score.earned } : null;
  }

  function migrateGrades(record) {
    if (record.kind !== 'assessment') return record;
    const original = record.metadata || {};
    const { score, ...metadata } = original;
    const history = (record.history || []).map(question => ({ ...question, grades: question.grades.map(grade => {
      if (!grade || !Object.hasOwn(grade, 'earned')) return grade;
      return { ...(questionGrade(grade) || { percentage: null }), at: grade.at };
    }) }));
    return { ...record, metadata: Object.hasOwn(original, 'score')
      ? { ...metadata, ...assignmentGrade(score, metadata.percentage) } : metadata, history };
  }

  function metadata(value) {
    return {
      name: label(value.name), status: statuses.has(value.status) ? value.status : null,
      dueAt: date(value.dueAt), availableAt: date(value.availableAt),
      submittedAt: date(value.submittedAt), gradedAt: date(value.gradedAt),
      ...assignmentGrade(value.score, value.percentage)
    };
  }

  function addCourse(entries, course, courseId, student) {
    if (courseId && course && (course.name || course.code || course.term)) entries.push({
      student, kind: 'course', id: courseId,
      metadata: { name: label(course.name), code: label(course.code), term: label(course.term?.label) }
    });
  }

  function annotationSummary(value) {
    if (!value || !Number.isSafeInteger(value.pages) || value.pages < 1) return {};
    const types = ['box', 'freeform', 'unknown'];
    return { annotations: { pages: Math.min(value.pages, 500),
      layers: Number.isSafeInteger(value.layers) ? Math.min(Math.max(value.layers, 0), 1000) : 0,
      types: types.filter(type => Array.isArray(value.types) && value.types.includes(type)) } };
  }

  function records(snapshot, route, student) {
    const entries = [];
    const course = snapshot.course;
    const courseId = route.type === 'course' ? id(route.id) : id(course?.id);
    addCourse(entries, course, courseId, student);
    if (route.type === 'index' && Array.isArray(snapshot.courses)) {
      for (const item of snapshot.courses.slice(0, 250)) addCourse(entries, item, id(item?.id), student);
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
        student, kind: 'assessment', id: route.id, courseId, metadata: metadata(assessment), detail: true,
        ...annotationSummary(assessment.annotations),
        questions: (Array.isArray(assessment.questions) ? assessment.questions : []).slice(0, 60)
          .flatMap(question => {
            const key = id(question?.id) || label(question?.name)?.toLowerCase();
            const marks = questionGrade(question?.score);
            return key && marks ? [{ key, name: label(question.name), ...marks }] : [];
          }),
        ...(Array.isArray(snapshot.feedbackKeys) ? {
          feedbackKeys: [...new Set(snapshot.feedbackKeys.slice(0, MAX_TERMS).filter(key => /^[a-f0-9]{64}$/.test(key)))]
            .map(key => student + ':' + key)
        } : {})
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
    for (const { key, name, ...grade } of new Map((next.questions || []).map(question => [question.key, question])).values()) {
      const question = history.get(key) || { key, name, grades: [] };
      const latest = question.grades.at(-1);
      if (!latest || latest.percentage !== grade.percentage || latest.pointsEarned !== grade.pointsEarned) {
        question.grades.push({ ...grade, at: now });
      }
      question.grades = question.grades.slice(-MAX_HISTORY);
      history.delete(key);
      history.set(key, question);
    }
    const { questions, metadata: incoming, ...record } = next;
    const metadata = { ...existing?.metadata, ...Object.fromEntries(Object.entries(incoming).filter(([, value]) => value !== null)) };
    if (!record.detail && existing?.detail && existing.metadata.status === 'graded' && incoming.status !== 'graded') {
      metadata.status = 'graded';
    } else if (['pending', 'upcoming', 'not-submitted', 'missing'].includes(incoming.status) && incoming.percentage == null) {
      metadata.percentage = null;
      metadata.weighting = null;
    }
    if (incoming.percentage != null && !incoming.weighting && metadata.weighting
        && Math.abs(metadata.weighting.percentage - incoming.percentage) > 0.51) {
      metadata.weighting = null;
    }
    return {
      ...existing, ...record, courseId: record.courseId || existing?.courseId || null,
      metadata,
      history: [...history.values()].slice(-60), updatedAt: now
    };
  }

  root.CBFCacheModel = { MAX_AGE, MAX_RECORDS, terms, digest, records, merge, migrateGrades };
})(globalThis);
