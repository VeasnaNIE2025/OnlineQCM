/**
 * 🖨️ របាយការណ៍លទ្ធផលប្រឡង (Student Exam Result Report) — A4 / Print → PDF
 *
 * ❗ ហេតុអ្វីបង្កើតនៅលើ Browser?
 *    - Backend ដែលកំពុងដំណើរការ (Cloudflare Workers) មិនអាចប្រើ pdfkit បានទេ
 *      ព្រោះវាត្រូវការ `fs` និង Node streams។
 *    - pdf-lib ដំណើរការបាន ប៉ុន្តែមិនគាំទ្រការតម្រៀបអក្សរខ្មែរ (complex script shaping)
 *      ដូច្នេះអក្សរខ្មែរនឹងចេញមិនត្រឹមត្រូវ។
 *    - ដូច្នេះ backend ផ្ញើ JSON មកវិញ ហើយយើងបង្ហាញជា HTML A4 រួចបើក
 *      "បោះពុម្ព → រក្សាទុកជា PDF" របស់ Browser (អក្សរខ្មែរត្រឹមត្រូវ ១០០%,
 *      អត្ថបទអាច Copy/Search បាន, គ្មាន dependency ថ្មី)។
 */

const SCHOOL_NAME = 'វិចប.ព្រះនរោត្តមសីហមុនី';
const SYSTEM_NAME = 'QCM Examination System';

// ── Helpers ───────────────────────────────────────────────────
const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const pad2 = (n) => String(n).padStart(2, '0');

const fmtDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const fmtNum = (value, digits = 0) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n.toFixed(digits) : (0).toFixed(digits);
};

/** ឈ្មោះឯកសារត្រឹមត្រូវ (គ្មាន / \ : * ? " < > | ) — Windows មិនអនុញ្ញាត */
export const sanitizeFileName = (name = '') => {
  const cleaned = String(name)
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'student';
};

/** កម្រិតលទ្ធផល — ដូចគ្នានឹង backend/controllers/exportController.js */
const getResultLevel = (percentage) => {
  if (percentage >= 70) return { label: 'ជាប់', color: '#1e7e34', bg: '#e8f5e9', border: '#28a745' };
  if (percentage >= 50) return { label: 'មធ្យម', color: '#b35c00', bg: '#fff8e1', border: '#e67e22' };
  return { label: 'ធ្លាក់', color: '#b02a37', bg: '#ffebee', border: '#dc3545' };
};

const OPTION_KEYS = ['option_a', 'option_b', 'option_c', 'option_d'];
const OPTION_LETTERS = { a: 'ក', b: 'ខ', c: 'គ', d: 'ឃ' };

// ── Styles (A4) ───────────────────────────────────────────────
const buildStyles = () => `
  @page { size: A4; margin: 12mm 12mm 14mm; }

  * { box-sizing: border-box; }

  html, body { margin: 0; padding: 0; }

  body {
    font-family: 'Kantumruy Pro', 'Khmer OS Battambang', 'Khmer OS', 'Battambang', sans-serif;
    font-size: 12px;
    line-height: 1.7;
    color: #111;
    background: #eef1f5;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .toolbar {
    position: sticky; top: 0; z-index: 10;
    display: flex; gap: 10px; justify-content: center; align-items: center;
    padding: 10px; background: #1f2937; color: #fff;
    box-shadow: 0 2px 8px rgba(0,0,0,.2);
  }
  .toolbar .hint { font-size: 12px; opacity: .85; }
  .toolbar button {
    font-family: inherit; font-size: 13px; font-weight: 600;
    padding: 8px 16px; border-radius: 8px; border: 0; cursor: pointer;
  }
  .toolbar .btn-print { background: #dc3545; color: #fff; }
  .toolbar .btn-print:hover { background: #b02a37; }
  .toolbar .btn-close { background: #e5e7eb; color: #111; }
  .toolbar .btn-close:hover { background: #d1d5db; }

  .sheet {
    width: 210mm; min-height: 297mm;
    margin: 12px auto 32px; padding: 12mm;
    background: #fff; box-shadow: 0 6px 24px rgba(0,0,0,.12);
  }

  /* ── Header ── */
  table.hdr { width: 100%; border-collapse: collapse; }
  table.hdr td { vertical-align: top; border: 0; padding: 0; }
  .hdr-left { width: 40%; text-align: center; }
  .hdr-left img { width: 62px; height: 62px; object-fit: contain; }
  .hdr-left .school { margin-top: 4px; font-size: 11px; font-weight: 600; }
  .hdr-right { width: 60%; text-align: center; }
  .hdr-right .kingdom { font-size: 13px; font-weight: 700; }
  .hdr-right .motto { font-size: 12px; margin-top: 2px; }
  .hdr-right .rule { width: 58%; height: 1px; margin: 6px auto 0; background: #333; }

  .report-title { text-align: center; margin: 14px 0 4px; }
  .report-title .en { font-size: 13px; font-weight: 700; letter-spacing: .5px; }
  .report-title .km { font-size: 16px; font-weight: 700; margin-top: 2px; }
  .report-title .sub { font-size: 11px; color: #555; margin-top: 2px; }
  .divider { height: 2px; background: #333; margin: 8px 0 10px; }

  /* ── Tables ── */
  table { width: 100%; border-collapse: collapse; }
  table.info td { padding: 3px 6px; vertical-align: top; font-size: 12px; }
  table.info td.label { width: 22%; font-weight: 700; white-space: nowrap; }
  table.info td.value { width: 28%; }

  /* ── Score summary ── */
  table.score {
    margin-top: 10px;
    border: 2px solid var(--score-border);
    background: var(--score-bg);
    page-break-inside: avoid;
  }
  table.score td {
    padding: 8px 10px; text-align: center; vertical-align: middle;
    border-right: 1px solid rgba(0,0,0,.08);
  }
  table.score td:last-child { border-right: 0; }
  table.score .cap { font-size: 10px; color: #444; font-weight: 600; }
  table.score .big { font-size: 20px; font-weight: 700; }
  table.score .mid { font-size: 13px; font-weight: 700; }
  table.score .verdict { font-size: 15px; font-weight: 700; color: var(--score-border); }

  .legend { margin: 10px 0 6px; font-size: 11px; color: #333; }
  .legend span { display: inline-block; margin-right: 14px; }
  .legend .dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 4px; }

  /* ── Answers table ── */
  .section-title {
    margin: 12px 0 6px; font-size: 13px; font-weight: 700;
    padding: 5px 10px; background: #f0f2f5; border-left: 4px solid #374151;
  }
  table.answers { border: 1px solid #b9bec7; }
  table.answers thead th {
    background: #e9ecef; font-size: 11px; font-weight: 700;
    padding: 6px 5px; border: 1px solid #b9bec7; text-align: center;
  }
  table.answers tbody td {
    padding: 6px; border: 1px solid #d5d9e0; font-size: 11.5px; vertical-align: top;
  }
  table.answers tbody tr:nth-child(even) td { background: #fafbfc; }
  table.answers thead { display: table-header-group; }
  table.answers tr { page-break-inside: avoid; }
  .col-no { width: 30px; text-align: center; font-weight: 700; }
  .col-ans { width: 62px; text-align: center; font-weight: 700; }
  .col-pts { width: 52px; text-align: center; }
  .col-res { width: 54px; text-align: center; font-weight: 700; }

  .q-text { font-weight: 600; }
  ul.opts { list-style: none; margin: 4px 0 0; padding: 0; }
  ul.opts li { padding: 1px 4px; border-radius: 3px; line-height: 1.5; }
  ul.opts li.chosen { background: #dbeafe; }
  ul.opts li.correct { background: #d4f4dd; font-weight: 600; }
  ul.opts li.chosen.correct { background: #c3ebd0; }
  .q-img { display: block; max-width: 180px; max-height: 130px; margin: 4px 0 2px; }
  .ok { color: #1e7e34; }
  .bad { color: #b02a37; }
  .muted { color: #6b7280; }

  .empty-note { padding: 14px; text-align: center; color: #6b7280; border: 1px dashed #c3c8d0; }

  /* ── Footer / signature ── */
  .sign { margin-top: 22px; width: 100%; page-break-inside: avoid; }
  .sign td { width: 50%; text-align: center; font-size: 11.5px; vertical-align: top; }
  .sign .line { margin-top: 34px; color: #555; }
  .foot-note { margin-top: 10px; font-size: 10px; color: #6b7280; text-align: center; }

  @media print {
    body { background: #fff; font-size: 11.5px; }
    .toolbar { display: none !important; }
    .sheet { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
  }
`;

// ── Header ────────────────────────────────────────────────────
const buildHeader = () => {
  const logoUrl = typeof window !== 'undefined' ? `${window.location.origin}/favicon.svg` : '';
  return `
    <table class="hdr">
      <tr>
        <td class="hdr-left">
          ${logoUrl ? `<img src="${logoUrl}" alt="logo" onerror="this.style.display='none'" />` : ''}
          <div class="school">${esc(SCHOOL_NAME)}</div>
        </td>
        <td class="hdr-right">
          <div class="kingdom">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div class="motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          <div class="rule"></div>
        </td>
      </tr>
    </table>
    <div class="report-title">
      <div class="en">${esc(SYSTEM_NAME)}</div>
      <div class="km">របាយការណ៍លទ្ធផលប្រឡង</div>
      <div class="sub">បង្កើតនៅ ${esc(fmtDateTime(new Date()))}</div>
    </div>
    <div class="divider"></div>
  `;
};

// ── Student info ──────────────────────────────────────────────
const buildInfoTable = (r) => {
  const rows = [
    ['ឈ្មោះសិស្ស', r.studentName, 'ថ្នាក់', r.className || '—'],
    ['អ៊ីមែល', r.studentEmail || '—', 'មុខវិជ្ជា', r.subjectName || '—'],
    ['ការប្រឡង', r.examTitle || '—', 'រយៈពេល', r.duration != null ? `${r.duration} នាទី` : '—'],
    ['ថ្ងៃប្រឡង', fmtDateTime(r.submittedAt), 'លេខសម្គាល់', r.id != null ? `#${r.id}` : '—'],
  ];

  return `
    <table class="info">
      ${rows.map(([l1, v1, l2, v2]) => `
        <tr>
          <td class="label">${esc(l1)}:</td>
          <td class="value">${esc(v1 || '—')}</td>
          <td class="label">${esc(l2)}:</td>
          <td class="value">${esc(v2 || '—')}</td>
        </tr>
      `).join('')}
    </table>
  `;
};

// ── Score summary ─────────────────────────────────────────────
const buildScoreBox = (r, answers) => {
  const percentage = parseFloat(r.percentage || 0);
  const level = getResultLevel(percentage);

  const correctCount = answers.filter(a => a.isCorrect === true || a.isCorrect === 1).length;
  const wrongCount = answers.length - correctCount;
  const totalPoints = r.totalPoints != null ? r.totalPoints : answers.reduce((s, a) => s + (parseFloat(a.points) || 0), 0);

  return `
    <table class="score" style="--score-border:${level.border}; --score-bg:${level.bg};">
      <tr>
        <td style="width:25%">
          <div class="cap">ពិន្ទុ</div>
          <div class="mid">${esc(fmtNum(r.totalScore))} / ${esc(fmtNum(totalPoints))}</div>
        </td>
        <td style="width:22%">
          <div class="cap">ភាគរយ</div>
          <div class="big" style="color:${level.color}">${esc(fmtNum(percentage, 1))}%</div>
        </td>
        <td style="width:29%">
          <div class="cap">ចម្លើយ</div>
          <div class="mid">
            <span class="ok">✓ ${correctCount}</span>
            <span class="muted"> / </span>
            <span class="bad">✗ ${wrongCount}</span>
            <span class="muted"> (${answers.length} សំណួរ)</span>
          </div>
        </td>
        <td style="width:24%">
          <div class="cap">លទ្ធផល</div>
          <div class="verdict">[ ${esc(level.label)} ]</div>
        </td>
      </tr>
    </table>
    <div class="legend">
      <span><span class="dot" style="background:#d4f4dd;border:1px solid #28a745"></span>ចម្លើយត្រឹមត្រូវ</span>
      <span><span class="dot" style="background:#dbeafe;border:1px solid #2563eb"></span>ចម្លើយដែលសិស្សជ្រើស</span>
      <span><span class="dot" style="background:#ffebee;border:1px solid #dc3545"></span>ចម្លើយខុស</span>
    </div>
  `;
};

// ── Answers detail ────────────────────────────────────────────
const buildAnswerRows = (answers) => answers.map((a, index) => {
  const isCorrect = a.isCorrect === true || a.isCorrect === 1;
  const selected = (a.selectedOption || '').toLowerCase();
  const correct = (a.correctAnswer || '').toLowerCase();

  const options = OPTION_KEYS
    .map((key) => {
      const letter = key.slice(-1); // option_a → a
      const text = a[key];
      if (!text) return '';
      const cls = [
        letter === selected ? 'chosen' : '',
        letter === correct ? 'correct' : '',
      ].filter(Boolean).join(' ');
      return `<li class="${cls}">${esc(OPTION_LETTERS[letter] || letter.toUpperCase())}. ${esc(text)}</li>`;
    })
    .join('');

  const image = a.imageUrl
    ? `<img class="q-img" src="${esc(a.imageUrl)}" alt="question image" />`
    : '';

  return `
    <tr>
      <td class="col-no">${index + 1}</td>
      <td>
        <div class="q-text">${esc(a.questionText || '—')}</div>
        ${image}
        ${options ? `<ul class="opts">${options}</ul>` : ''}
      </td>
      <td class="col-ans">${selected ? esc(OPTION_LETTERS[selected] || selected.toUpperCase()) : '<span class="muted">—</span>'}</td>
      <td class="col-ans">${correct ? esc(OPTION_LETTERS[correct] || correct.toUpperCase()) : '<span class="muted">—</span>'}</td>
      <td class="col-pts">${esc(fmtNum(a.pointsEarned))} / ${esc(fmtNum(a.points))}</td>
      <td class="col-res ${isCorrect ? 'ok' : 'bad'}">${isCorrect ? '✓' : '✗'}</td>
    </tr>
  `;
}).join('');

const buildAnswersSection = (answers) => {
  if (!answers.length) {
    return `
      <div class="section-title">ព័ត៌មានលម្អិតចម្លើយ</div>
      <div class="empty-note">មិនមានទិន្នន័យចម្លើយសម្រាប់លទ្ធផលនេះទេ</div>
    `;
  }

  return `
    <div class="section-title">ព័ត៌មានលម្អិតចម្លើយ (${answers.length} សំណួរ)</div>
    <table class="answers">
      <thead>
        <tr>
          <th class="col-no">#</th>
          <th>សំណួរ / ជម្រើសចម្លើយ</th>
          <th class="col-ans">សិស្សឆ្លើយ</th>
          <th class="col-ans">ចម្លើយត្រូវ</th>
          <th class="col-pts">ពិន្ទុ</th>
          <th class="col-res">លទ្ធផល</th>
        </tr>
      </thead>
      <tbody>${buildAnswerRows(answers)}</tbody>
    </table>
  `;
};

// ── Footer / signature ────────────────────────────────────────
const buildFooter = (r) => `
  <table class="sign">
    <tr>
      <td>
        <div>ថ្ងៃទី ${esc(fmtDateTime(new Date()).slice(0, 10))}</div>
        <div class="line">ហត្ថលេខាអ្នកធ្វើរបាយការណ៍<br />..............................</div>
      </td>
      <td>
        <div>បានត្រួតពិនិត្យដោយ</div>
        <div class="line">ហត្ថលេខាគ្រូបង្រៀន / នាយកសាលា<br />..............................</div>
      </td>
    </tr>
  </table>
  <div class="foot-note">
    របាយការណ៍នេះបង្កើតដោយស្វ័យប្រវត្តិពីប្រព័ន្ធ ${esc(SYSTEM_NAME)} —
    លទ្ធផលប្រឡងលេខ #${esc(r.id != null ? r.id : '—')}
  </div>
`;

/**
 * បង្កើត HTML ពេញលេញនៃរបាយការណ៍ (A4)
 * @param {{ result: object, answers: object[] }} payload — ទិន្នន័យពី GET /admin/export/result/:id/pdf
 * @returns {string} HTML document
 */
export const buildExamResultReportHTML = (payload = {}) => {
  const result = payload.result || payload || {};
  const answers = Array.isArray(payload.answers) ? payload.answers : [];

  // Browser ប្រើ <title> ជាឈ្មោះឯកសារពេល "រក្សាទុកជា PDF"
  const docTitle = `លទ្ធផល_${sanitizeFileName(`${result.studentName || 'student'}_${result.id != null ? result.id : ''}`)}`;

  return `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(docTitle)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Kantumruy+Pro:wght@300;400;500;600;700&display=swap" rel="stylesheet" />
  <style>${buildStyles()}</style>
</head>
<body>
  <div class="toolbar">
    <button class="btn-print" onclick="window.print()">🖨 បោះពុម្ព / រក្សាទុកជា PDF</button>
    <span class="hint">ជ្រើស "Save as PDF" ក្នុងប្រអប់បោះពុម្ព</span>
    <button class="btn-close" onclick="window.close()">បិទ</button>
  </div>

  <div class="sheet">
    ${buildHeader()}
    ${buildInfoTable(result)}
    ${buildScoreBox(result, answers)}
    ${buildAnswersSection(answers)}
    ${buildFooter(result)}
  </div>
</body>
</html>`;
};

/**
 * បើករបាយការណ៍ក្នុងវីនដូថ្មី រួចបើកប្រអប់បោះពុម្ព (Save as PDF)
 * @param {{ result: object, answers: object[] }} payload
 * @param {Window|null} targetWindow — វីនដូដែលបើករួច (ដើម្បីកុំឱ្យ popup blocker បិទ)
 * @returns {Window|null} វីនដូរបាយការណ៍ ឬ null បើត្រូវបានទប់ស្កាត់
 */
export const printExamResultReport = (payload = {}, targetWindow = null) => {
  if (typeof window === 'undefined') return null;

  const win = targetWindow || window.open('', '_blank', 'width=1024,height=820');
  if (!win) return null; // popup blocked

  win.document.open();
  win.document.write(buildExamResultReportHTML(payload));
  win.document.close();

  const triggerPrint = () => {
    try {
      win.focus();
      win.print();
    } catch (error) {
      console.error('print() failed:', error);
    }
  };

  // រង់ចាំពុម្ពអក្សរខ្មែរ load សិន ទើបបោះពុម្ព (បើអត់ អក្សរខ្មែរអាចខូច)
  const fonts = win.document.fonts;
  if (fonts && fonts.ready && typeof fonts.ready.then === 'function') {
    fonts.ready
      .then(() => setTimeout(triggerPrint, 250))
      .catch(() => setTimeout(triggerPrint, 600));
  } else {
    setTimeout(triggerPrint, 700);
  }

  return win;
};
