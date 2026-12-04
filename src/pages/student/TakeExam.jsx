// frontend/src/pages/student/TakeExam.jsx
import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import studentExamService from '../../services/studentExamService';

/* ────────────────────────────────────────────────────────────────
   Session helpers (localStorage)
   ────────────────────────────────────────────────────────────────
   iPhone / iOS Safari បង្កក ឬបិទ tab ញឹកញាប់ (lock screen, ប្តូរ app)
   → ទុក deadline ជាម៉ោងដាច់ខាត + ចម្លើយ ដើម្បីឱ្យការប្រឡងបន្តពីកន្លែងចាស់
     មិនចាប់ម៉ោងថ្មី និងមិនបាត់ចម្លើយពេល page reload ។
   ──────────────────────────────────────────────────────────────── */
const sessionKeyFor = (examId, userId) => `exam_session:${examId}:${userId || 'anon'}`;
const ANSWER_OPTIONS = ['a', 'b', 'c', 'd'];

/* ────────────────────────────────────────────────────────────────
   Auto-retry (internet ដាច់ / គាំង)
   → ព្យាយាមបញ្ជូនឡើងវិញដោយស្វ័យប្រវត្តិ បែប exponential backoff
     5s → 10s → 20s → 30s (អតិបរមា 6 ដង) បន្ទាប់មករង់ចាំសិស្សចុចដោយខ្លួនឯង
   ──────────────────────────────────────────────────────────────── */
const MAX_AUTO_RETRIES = 6;
const RETRY_BASE_DELAY = 5000;
const RETRY_MAX_DELAY = 30000;


const readSession = (key) => {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data.deadline !== 'number') return null;
    return data;
  } catch {
    return null;
  }
};

const writeSession = (key, data) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {
    /* private mode / quota — មិនអីទេ */
  }
};

const clearSession = (key) => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
};

const TakeExam = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const userId = user?.id;

  const [exam, setExam] = useState(null);
  const [answers, setAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(null); // វិនាទីដែលនៅសល់ (null = មិនទាន់ផ្ទុក)
  const [deadlineMs, setDeadlineMs] = useState(0); // ម៉ោងបញ្ចប់ដាច់ខាត (ms)
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' && navigator.onLine === false
  );

  // Refs → ការពារ race condition ពេល submit ស្វ័យប្រវត្តិ និងងាយស្រួល clear timer
  const keyRef = useRef(null); // localStorage key
  const deadlineRef = useRef(0); // ម៉ោងបញ្ចប់ដាច់ខាត (ms) — ជាប្រភពការពិតតែមួយ
  const timerRef = useRef(null); // interval id
  const submittingRef = useRef(false); // lock ពេលកំពុងបញ្ជូន
  const submittedRef = useRef(false); // បញ្ជូនជោគជ័យហើយ
  const failedRef = useRef(false); // បញ្ជូនចុងក្រោយបរាជ័យ (រង់ចាំសិស្សចុច retry)
  const answersRef = useRef({}); // ចម្លើយចុងក្រោយ (សម្រាប់ timer / async)
  const retryTimerRef = useRef(null); // setTimeout សម្រាប់ auto-retry
  const retryCountRef = useRef(0); // ចំនួនព្យាយាមស្វ័យប្រវត្តិ
  const doSubmitRef = useRef(null); // ចង្អុលទៅ doSubmit ចុងក្រោយ (កុំឱ្យជាប់ stale closure)

  // Keep ref in sync with current answers
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  // Load exam data when component mounts
  const loadExam = useCallback(async () => {
    try {
      const data = await studentExamService.getExamDetails(id);
      setExam(data);
      setLoadError('');

      const key = sessionKeyFor(id, userId);
      keyRef.current = key;

      // ── ពេលវេលាដែលនៅសល់ ──────────────────────────────────
      // server គណនាតាមម៉ោង DB (remainingSeconds) → ជាអាទិភាព
      // បើ backend ចាស់មិនផ្ញើមក → ប្រើ localStorage ឬ duration ធម្មតា
      const durationFallback = Math.max(0, Math.round(Number(data.duration) * 60) || 0);
      const fullSec =
        data.durationSeconds !== undefined && data.durationSeconds !== null
          ? Math.max(0, Math.round(Number(data.durationSeconds)) || 0)
          : durationFallback;

      const serverSec =
        data.remainingSeconds === undefined || data.remainingSeconds === null
          ? null
          : Math.max(0, Math.round(Number(data.remainingSeconds)) || 0);

      const saved = readSession(key);

      let remainingSec;
      if (serverSec !== null) {
        remainingSec = serverSec;
      } else if (saved && saved.deadline > Date.now()) {
        remainingSec = Math.ceil((saved.deadline - Date.now()) / 1000);
      } else {
        remainingSec = fullSec;
      }

      // ── ស្តារចម្លើយ (ករណី iPhone reload / បិទ tab ពេលកំពុងប្រឡង) ──
      const initial = {};
      (data.Questions || []).forEach((_, idx) => {
        initial[idx] = '';
      });

      let restored = 0;
      if (saved && saved.answers && typeof saved.answers === 'object') {
        Object.keys(initial).forEach((idx) => {
          const val = saved.answers[idx];
          if (ANSWER_OPTIONS.includes(val)) {
            initial[idx] = val;
            restored += 1;
          }
        });
      }

      setAnswers(initial);
      answersRef.current = initial;

      const deadline = Date.now() + remainingSec * 1000;
      deadlineRef.current = deadline;
      setDeadlineMs(deadline);
      setTimeLeft(remainingSec);
      writeSession(key, { deadline, answers: initial });

      if (restored > 0) {
        toast.success(`បានស្តារចម្លើយ ${restored} សំណួរ និងពេលវេលាដែលនៅសល់`);
      }

      // បើម៉ោងអស់តាំងពីពេលផ្ទុក ហើយគ្មានចម្លើយសល់ → មិនបញ្ជូនស្វ័យប្រវត្តិទេ
      // (ការពារការបញ្ជូនចម្លើយទទេ 0 ពិន្ទុ ដោយមិនដឹងខ្លួន)
      if (remainingSec <= 0 && restored === 0) {
        failedRef.current = true;
        setSubmitError('អស់ម៉ោងប្រឡងហើយ — គ្មានចម្លើយដែលបានរក្សាទុកទេ។ បើអ្នកបានឆ្លើយរួច សូមចុច «ព្យាយាមបញ្ជូនម្ដងទៀត»។');
      }
    } catch (error) {
      console.error('Load exam error:', error);
      const status = error.response?.status;

      // ── បណ្តាញដាច់ / គាំង (គ្មាន response) ─────────────────────
      // មិនបោះបង់ session ទេ → ចម្លើយ និងម៉ោងនៅក្នុងឧបករណ៍ដដែល
      // ហើយពេល internet ត្រឡប់មកវិញ ប្រព័ន្ធនឹងផ្ទុកឡើងវិញស្វ័យប្រវត្តិ
      if (!error.response) {
        setLoadError('គ្មានការតភ្ជាប់ internet ឬបណ្តាញយឺត — ចម្លើយរបស់អ្នកនៅរក្សាទុកក្នុងឧបករណ៍ដដែល។ សូមពិនិត្យបណ្តាញ ហើយព្យាយាមម្ដងទៀត។');
        toast.error('គ្មាន internet — មិនអាចផ្ទុកការប្រឡងបានទេ');
        return;
      }

      toast.error(error.response?.data?.message || 'មិនអាចផ្ទុកការប្រឡងបានទេ');
      // session នេះប្រើបន្តមិនបានទេ (បានបញ្ជូនរួច / អស់ម៉ោង / មិនទាន់ចាប់ផ្តើម)
      if (status === 400 || status === 404) clearSession(sessionKeyFor(id, userId));
      navigate('/student/dashboard', { replace: true });
    } finally {
      setLoading(false);
    }
  }, [id, navigate, userId]);

  useEffect(() => {
    loadExam();
  }, [loadExam]);

  /* ────────────────────────────────────────────────────────────
     Auto-retry helpers — បញ្ជូនឡើងវិញដោយស្វ័យប្រវត្តិ ពេល internet ដាច់/គាំង
     ──────────────────────────────────────────────────────────── */
  const clearRetry = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const scheduleRetry = useCallback(() => {
    clearRetry();
    if (submittedRef.current) return;
    if (retryCountRef.current >= MAX_AUTO_RETRIES) return;

    const attempt = retryCountRef.current;
    const delay = Math.min(RETRY_MAX_DELAY, RETRY_BASE_DELAY * 2 ** attempt);
    retryCountRef.current = attempt + 1;

    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      if (submittedRef.current || submittingRef.current) return;
      const expired = deadlineRef.current > 0 && deadlineRef.current - Date.now() <= 0;
      doSubmitRef.current?.(expired ? 'timeout' : 'manual');
    }, delay);
  }, [clearRetry]);


  /* ────────────────────────────────────────────────────────────
     Submit (manual + auto) — ត្រូវហៅតែពី event/timer ប៉ុណ្ណោះ
     មិនត្រូវហៅនៅក្នុង setState updater ទេ (React អាចហៅ updater ច្រើនដង)
     ──────────────────────────────────────────────────────────── */
  const doSubmit = useCallback(
    async (reason) => {
      if (submittingRef.current || submittedRef.current) return;

      submittingRef.current = true;
      failedRef.current = false;
      setSubmitting(true);
      setSubmitError('');

      if (reason === 'timeout') {
        toast.error('អស់ម៉ោងហើយ! កំពុងបញ្ជូនចម្លើយស្វ័យប្រវត្តិ...');
      }

      // បញ្ជូនតាមលំដាប់ index នៃសំណួរ ដើម្បីកុំឱ្យចម្លើយរញ៉េរញ៉ៃ
      const total = exam?.Questions?.length || 0;
      const answerArray = Array.from({ length: total }, (_, idx) => answersRef.current[idx] || '');

      try {
        const result = await studentExamService.submitExam(id, answerArray);

        submittedRef.current = true;
        retryCountRef.current = 0;
        clearRetry();
        if (keyRef.current) clearSession(keyRef.current);
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }

        if (result?.alreadySubmitted) {
          toast.success('ចម្លើយរបស់អ្នកត្រូវបានបញ្ជូនរួចហើយ');
        } else {
          const title = reason === 'timeout' ? 'អស់ពេល!' : 'ប្រឡងបានបញ្ចប់!';
          toast.success(`${title} ពិន្ទុ: ${result.totalScore}/${result.totalPoints} (${result.percentage}%)`);
        }

        navigate('/student/dashboard', { replace: true });
      } catch (error) {
        console.error('Submit error:', error);
        submittingRef.current = false;
        failedRef.current = true;
        setSubmitting(false);

        const isNetworkIssue = !error.response; // ដាច់ internet / timeout / server មិនឆ្លើយ
        const isServerIssue = !!error.response && error.response.status >= 500;

        let msg;
        if (isNetworkIssue) {
          msg = 'គ្មានការតភ្ជាប់ internet ឬបណ្តាញគាំង — ចម្លើយរក្សាទុកក្នុងឧបករណ៍រួចហើយ។ ប្រព័ន្ធនឹងព្យាយាមបញ្ជូនឡើងវិញស្វ័យប្រវត្តិ។';
        } else if (isServerIssue) {
          msg = 'ម៉ាស៊ីនមេមានបញ្ហាបណ្ដោះអាសន្ន — កំពុងព្យាយាមបញ្ជូនឡើងវិញ...';
        } else {
          msg = error.response?.data?.message || 'មានបញ្ហាក្នុងការបញ្ជូនចម្លើយ — សូមព្យាយាមម្ដងទៀត';
        }

        setSubmitError(msg);
        // បង្ហាញ toast តែលើកដំបូង (កុំរំខានពេល auto-retry ធ្វើម្តងហើយម្តងទៀត)
        if (retryCountRef.current === 0) toast.error(msg);

        // បណ្តាញដាច់ ឬ server មានបញ្ហា → ព្យាយាមស្វ័យប្រវត្តិ (5s → 10s → 20s → 30s)
        if (isNetworkIssue || isServerIssue) scheduleRetry();
      }
    },
    [exam, id, navigate, clearRetry, scheduleRetry]
  );

  // រក្សា doSubmit ចុងក្រោយក្នុង ref (សម្រាប់ setTimeout / event listener)
  useEffect(() => {
    doSubmitRef.current = doSubmit;
  }, [doSubmit]);

  /* ────────────────────────────────────────────────────────────
     Countdown — គណនាពី deadline ដាច់ខាត (Date.now) មិនរាប់ថយក្រោយតាម tick
     ✅ ធន់នឹងការ throttle / pause / burst របស់ setInterval នៅ iOS Safari
        (មូលហេតុដែល iPhone auto-submit មុនអស់ម៉ោង)
     ✅ គណនាឡើងវិញភ្លាមពេល page ត្រឡប់មកវិញ (visibilitychange / pageshow)
     ──────────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!deadlineMs) return;
    deadlineRef.current = deadlineMs;

    const stopTimer = () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        stopTimer();
        // side effect នៅក្រៅ state updater + មិន retry ស្វ័យប្រវត្តិដដែលៗ ពេលបញ្ជូនបរាជ័យ
        if (!failedRef.current) doSubmit('timeout');
      }
    };

    stopTimer();
    timerRef.current = setInterval(tick, 500);
    tick(); // គណនាភ្លាមៗ (ដោះបញ្ហា iPhone resume ពេល timer ជាប់ក្នុង background)

    const onVisible = () => {
      if (!document.hidden) tick();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    window.addEventListener('pageshow', tick);
    window.addEventListener('online', tick);

    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
      window.removeEventListener('pageshow', tick);
      window.removeEventListener('online', tick);
    };
  }, [deadlineMs, doSubmit]);

  /* ────────────────────────────────────────────────────────────
     បណ្តាញ — offline banner + បញ្ជូន/ផ្ទុកឡើងវិញភ្លាមពេល internet ត្រឡប់មកវិញ
     ──────────────────────────────────────────────────────────── */
  useEffect(() => {
    const goOffline = () => setIsOffline(true);

    const goOnline = () => {
      setIsOffline(false);

      if (loadError) {
        loadExam(); // បើធ្លាប់ផ្ទុកមិនបាន → ផ្ទុកឡើងវិញភ្លាម
        return;
      }
      // បើធ្លាប់បញ្ជូនបរាជ័យ → បញ្ជូនឡើងវិញភ្លាម (ចាប់ retry ថ្មី)
      if (!submittedRef.current && !submittingRef.current && failedRef.current) {
        retryCountRef.current = 0;
        clearRetry();
        const expired = deadlineRef.current > 0 && deadlineRef.current - Date.now() <= 0;
        doSubmitRef.current?.(expired ? 'timeout' : 'manual');
      }
    };

    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);

    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, [loadError, loadExam, clearRetry]);

  // ព្រមានមុនបិទ/ប្តូរ page ពេលការប្រឡងមិនទាន់បានបញ្ជូន
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (submittedRef.current || !deadlineRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // សម្អាត timer ពេលចាកចេញពី page
  useEffect(
    () => () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    },
    []
  );

  // រក្សាចម្លើយក្នុង localStorage (សម្រាប់ការស្តារពេល reload)
  useEffect(() => {
    if (!keyRef.current || !deadlineMs || submittedRef.current) return;
    writeSession(keyRef.current, { deadline: deadlineRef.current, answers });
  }, [answers, deadlineMs]);

  const handleSubmit = async () => {
    if (submittingRef.current || submittedRef.current) return;
    if (timeLeft > 0 && !window.confirm('តើអ្នកប្រាកដជាចង់បញ្ជូនចម្លើយហើយមែនទេ?')) return;
    retryCountRef.current = 0;
    clearRetry();
    await doSubmit('manual');
  };

  const retrySubmit = () => {
    retryCountRef.current = 0;
    clearRetry();
    doSubmit(timeLeft > 0 ? 'manual' : 'timeout');
  };

  const retryLoad = () => {
    setLoadError('');
    setLoading(true);
    loadExam();
  };

  const formatTime = (sec) => {
    const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const answeredCount = Object.values(answers).filter(a => a !== '').length;
  const total = exam?.Questions?.length || 0;
  const currentQ = exam?.Questions?.[currentIndex];
  const secondsLeft = timeLeft === null ? 0 : timeLeft;

  if (loadError && !exam) {
    return (
      <div className="container py-5 fade-in">
        <div className="card shadow-sm mx-auto" style={{ maxWidth: '560px' }}>
          <div className="card-body text-center">
            <div className="display-6">📡</div>
            <h5 className="mt-2">មិនអាចផ្ទុកការប្រឡងបានទេ</h5>
            <p className="text-muted mb-3">{loadError}</p>
            <button
              type="button"
              className="btn btn-primary me-2"
              onClick={retryLoad}
              disabled={loading}
            >
              ព្យាយាមម្ដងទៀត
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => navigate('/student/dashboard', { replace: true })}
            >
              ត្រឡប់ទៅទំព័រដើម
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border text-primary" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
        <p className="mt-2">កំពុងផ្ទុកការប្រឡង...</p>
      </div>
    );
  }

  if (!exam) return null;

  return (
    <div className="container py-4 fade-in">
      {/* Header with timer */}
      <div className="card shadow-sm mb-4">
        <div className={`card-header text-white ${secondsLeft <= 60 ? 'bg-danger' : secondsLeft <= 300 ? 'bg-warning' : 'bg-primary'}`}>
          <div className="d-flex justify-content-between">
            <h4 className="mb-0">{exam.title}</h4>
            <h3 className="mb-0 font-monospace">{formatTime(secondsLeft)}</h3>
          </div>
        </div>
        <div className="card-body">
          {exam.isRetake && (
            <div className="alert alert-warning py-2 px-3 mb-2 d-flex flex-wrap align-items-center gap-2">
              <span>🔄</span>
              <span>
                <strong>នេះជាការប្រឡងសា</strong> (អនុញ្ញាតដោយគ្រូ)
                {exam.attemptNumber ? ` — លើកទី ${exam.attemptNumber}` : ''}
                {exam.previousScore != null ? ` · ពិន្ទុលើកមុន ${Number(exam.previousScore).toFixed(1)}` : ''}
              </span>
            </div>
          )}
          <div className="row">
            <div className="col-md-6"><strong>មុខវិជ្ជា:</strong> {exam.subjectName}</div>
            <div className="col-md-6"><strong>វឌ្ឍនភាព:</strong> {answeredCount}/{total} សំណួរ</div>
          </div>
        </div>
      </div>

      {/* ── ស្ថានភាពបញ្ជូនចម្លើយ ── */}
      {/* ── ស្ថានភាពបណ្តាញ ── */}
      {isOffline && (
        <div className="alert alert-warning d-flex align-items-start gap-2">
          <span>📡</span>
          <span>
            គ្មាន internet — ចម្លើយ និងម៉ោងកំពុងរក្សាទុកក្នុងឧបករណ៍។
            អ្នកអាចបន្តឆ្លើយបានធម្មតា ហើយពេលបណ្តាញត្រឡប់មកវិញ ប្រព័ន្ធនឹងបញ្ជូនស្វ័យប្រវត្តិ។
          </span>
        </div>
      )}

      {submitting && (
        <div className="alert alert-info d-flex align-items-center gap-2">
          <span className="spinner-border spinner-border-sm" role="status" />
          <span>កំពុងបញ្ជូនចម្លើយ... សូមកុំបិទ page</span>
        </div>
      )}

      {!submitting && submitError && (
        <div className="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2">
          <span>{submitError}</span>
          <button type="button" className="btn btn-sm btn-danger" onClick={retrySubmit}>
            ព្យាយាមបញ្ជូនម្ដងទៀត
          </button>
        </div>
      )}

      {!submitting && !submitError && secondsLeft === 0 && (
        <div className="alert alert-danger mb-3">
          អស់ម៉ោងប្រឡង — ចម្លើយនឹងត្រូវបញ្ជូនស្វ័យប្រវត្តិ
        </div>
      )}

      {/* Question navigation pills */}
      <div className="card shadow-sm mb-4">
        <div className="card-body">
          <div className="d-flex flex-wrap gap-2 justify-content-center">
            {exam.Questions?.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentIndex(idx)}
                disabled={submitting}
                className={`btn ${currentIndex === idx ? 'btn-primary' : answers[idx] !== '' ? 'btn-success' : 'btn-outline-secondary'}`}
                style={{ width: '45px' }}
              >
                {idx + 1}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Current question card */}
      <div className="card shadow-sm mb-4">
        <div className="card-header bg-light">
          <div className="d-flex justify-content-between">
            <strong>សំណួរទី {currentIndex + 1} / {total}</strong>
            <span className="badge bg-info">{currentQ?.points} ពិន្ទុ</span>
          </div>
        </div>
        <div className="card-body">
          <p className="mb-4 fs-5">{currentQ?.questionText}</p>

          {/* ✅ Display image if provided */}
          {currentQ?.imageUrl && (
            <div className="text-center my-3">
              <img
                src={currentQ.imageUrl}
                alt="រូបភាពសម្រាប់សំណួរ"
                className="img-fluid rounded"
                style={{ maxWidth: '100%', maxHeight: '250px', objectFit: 'contain' }}
                onError={(e) => { e.target.style.display = 'none'; }}
              />
            </div>
          )}

          {/* Answer options */}
          {ANSWER_OPTIONS.map(opt => (
            <div className="form-check mb-3" key={opt}>
              <input
                className="form-check-input"
                type="radio"
                name="answer"
                id={`opt${opt}`}
                value={opt}
                checked={answers[currentIndex] === opt}
                disabled={submitting}
                onChange={() => {
                  const next = { ...answers, [currentIndex]: opt };
                  answersRef.current = next; // sync ភ្លាមៗ ដើម្បីឱ្យ timer submit ឃើញចម្លើយចុងក្រោយ
                  setAnswers(next);
                }}
              />
              <label className="form-check-label" htmlFor={`opt${opt}`}>
                <strong>{opt.toUpperCase()}.</strong> {currentQ?.[`option_${opt}`]}
              </label>
            </div>
          ))}
        </div>
      </div>

      {/* Navigation buttons */}
      <div className="d-flex justify-content-between mb-2">
        <button
          className="btn btn-secondary btn-lg"
          onClick={() => setCurrentIndex(prev => prev - 1)}
          disabled={currentIndex === 0 || submitting}
        >
          ◀ សំណួរមុន
        </button>
        {currentIndex === total - 1 ? (
          <button className="btn btn-success btn-lg" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'កំពុងផ្ញើ...' : 'បញ្ជូនចម្លើយ ✓'}
          </button>
        ) : (
          <button className="btn btn-primary btn-lg" onClick={() => setCurrentIndex(prev => prev + 1)} disabled={submitting}>
            សំណួរបន្ទាប់ ▶
          </button>
        )}
      </div>

      <p className="text-center text-muted small mb-5">
        ចម្លើយ និងពេលវេលាត្រូវបានរក្សាទុកស្វ័យប្រវត្តិ — បើ page reload ការប្រឡងនឹងបន្តដោយមិនបាត់ចម្លើយ
      </p>
    </div>
  );
};

export default TakeExam;

