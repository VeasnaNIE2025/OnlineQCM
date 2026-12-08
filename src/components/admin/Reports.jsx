
import React, { useState, useEffect } from 'react';
import { FaChartLine, FaUsers, FaBook, FaQuestionCircle, FaTrophy, FaClock, FaFileExcel, FaFilePdf, FaRedo } from 'react-icons/fa';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import reportService from '../../services/reportService';
import examService from '../../services/examService';
import exportService from '../../services/exportService';
import { printExamResultReport } from '../../utils/examResultReport';

const toFixed = (val, digits = 1) => parseFloat(val || 0).toFixed(digits);

const Reports = () => {
  const [loading, setLoading]                       = useState(true);
  const [activeTab, setActiveTab]                   = useState('dashboard');
  const [statistics, setStatistics]                 = useState({});
  const [examResults, setExamResults]               = useState([]);
  const [studentPerformance, setStudentPerformance] = useState([]);
  const [subjectPerformance, setSubjectPerformance] = useState([]);
  const [examAnalytics, setExamAnalytics]           = useState([]);
  const [topStudents, setTopStudents]               = useState([]);
  const [recentActivities, setRecentActivities]     = useState([]);
  const [exams, setExams]                           = useState([]);
  const [selectedExam, setSelectedExam]             = useState('');
  const [pdfLoading, setPdfLoading]                 = useState(null); // resultId being downloaded
  // 🎓 សិស្សតាមថ្នាក់
  const [classReport, setClassReport]               = useState({ classes: [], students: [], totalStudents: 0, noClass: 0 });
  const [selectedClass, setSelectedClass]           = useState('all');
  const [classSearch, setClassSearch]               = useState('');
  // 🔄 អនុញ្ញាតប្រឡងសា (retake) ត្រង់តារាងលទ្ធផលប្រឡង
  const [retakeRow, setRetakeRow]                   = useState(null); // row ដែលកំពុងអនុញ្ញាត
  const [retakeDays, setRetakeDays]                 = useState(7);    // 0 = គ្មានកំណត់
  const [retakeReason, setRetakeReason]             = useState('');
  const [retakeSaving, setRetakeSaving]             = useState(false);

  useEffect(() => { loadAllData(); loadClassReport(); }, []);

  useEffect(() => {
    loadExamResults(selectedExam || null);
  }, [selectedExam]);

  const loadAllData = async () => {
    try {
      setLoading(true);
      const [statsData, studentPerfData, subjectPerfData, examAnalyticsData,
             topStudentsData, activitiesData, examsData] = await Promise.all([
        reportService.getStatistics(),
        reportService.getStudentPerformance(),
        reportService.getSubjectPerformance(),
        reportService.getExamAnalytics(),
        reportService.getTopStudents(10),
        reportService.getRecentActivities(),
        examService.getExams()
      ]);
      setStatistics(statsData);
      setStudentPerformance(studentPerfData);
      setSubjectPerformance(subjectPerfData);
      setExamAnalytics(examAnalyticsData);
      setTopStudents(topStudentsData);
      setRecentActivities(activitiesData);
      setExams(examsData);
    } catch (error) {
      toast.error('មិនអាចផ្ទុកទិន្នន័យរបាយការណ៍បានទេ');
    } finally {
      setLoading(false);
    }
  };

  const loadExamResults = async (examId = null) => {
    try {
      const data = await reportService.getExamResultsReport(examId);
      setExamResults(data);
    } catch {}
  };

  // 🎓 ផ្ទុកបញ្ជីសិស្សតាមថ្នាក់ (ដាច់ដោយឡែក ដើម្បីកុំឱ្យប៉ះពាល់ tab ផ្សេង)
  const loadClassReport = async () => {
    try {
      const data = await reportService.getClassStudents();
      setClassReport(data);
    } catch { /* silent */ }
  };

  const getScoreColor = (val) => {
    const v = parseFloat(val || 0);
    if (v >= 70) return 'success';
    if (v >= 50) return 'warning';
    return 'danger';
  };

  const formatDate = (date) => date ? new Date(date).toLocaleString('km-KH') : '';

  // ── Excel handlers ──
  const getClassName = (classId) =>
    classReport.classes.find(c => String(c.id) === String(classId))?.name || '—';

  const classStudentsList = classReport.students.filter(s => {
    if (selectedClass === 'none') { if (s.classId) return false; }
    else if (selectedClass !== 'all' && String(s.classId) !== String(selectedClass)) return false;
    const q = classSearch.trim().toLowerCase();
    if (!q) return true;
    return (s.fullName || '').toLowerCase().includes(q)
      || (s.username || '').toLowerCase().includes(q)
      || (s.email || '').toLowerCase().includes(q);
  });

  const handleExportClassStudents = () => {
    try {
      const rows = classStudentsList.map((s, i) => ({
        '#': i + 1,
        'ឈ្មោះពេញ': s.fullName || '',
        'ឈ្មោះអ្នកប្រើ': s.username || '',
        'អ៊ីមែល': s.email || '',
        'ថ្នាក់': getClassName(s.classId),
        'ស្ថានភាព': s.isActive ? 'សកម្ម' : 'បិទ',
      }));
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '#': '', 'ឈ្មោះពេញ': 'មិនមានទិន្នន័យ' }]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'សិស្សតាមថ្នាក់');
      const clsLabel = selectedClass === 'all'
        ? 'ទាំងអស់'
        : (selectedClass === 'none' ? 'គ្មានថ្នាក់' : getClassName(selectedClass));
      XLSX.writeFile(wb, `សិស្សថ្នាក់_${clsLabel}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success('ទាញយកបានជោគជ័យ!');
    } catch {
      toast.error('មិនអាចទាញយកឯកសារបានទេ');
    }
  };

  const handleExportExamResults = async () => {
    try {
      toast.loading('កំពុងទាញយក...', { id: 'export' });
      const data = await exportService.exportExamResults(selectedExam || null);
      const filename = selectedExam
        ? `លទ្ធផលប្រឡង_${exams.find(e => e.id == selectedExam)?.title}_${Date.now()}.xlsx`
        : `លទ្ធផលប្រឡងទាំងអស់_${Date.now()}.xlsx`;
      exportService.downloadFile(data, filename);
      toast.success('ទាញយកបានជោគជ័យ!', { id: 'export' });
    } catch { toast.error('មិនអាចទាញយកឯកសារបានទេ', { id: 'export' }); }
  };

  const handleExportStudentPerformance = async () => {
    try {
      toast.loading('កំពុងទាញយក...', { id: 'export' });
      const data = await exportService.exportStudentPerformance();
      exportService.downloadFile(data, `ដំណើរការសិស្ស_${Date.now()}.xlsx`);
      toast.success('ទាញយកបានជោគជ័យ!', { id: 'export' });
    } catch { toast.error('មិនអាចទាញយកឯកសារបានទេ', { id: 'export' }); }
  };

  const handleExportSubjectPerformance = async () => {
    try {
      toast.loading('កំពុងទាញយក...', { id: 'export' });
      const data = await exportService.exportSubjectPerformance();
      exportService.downloadFile(data, `ដំណើរការមុខវិជ្ជា_${Date.now()}.xlsx`);
      toast.success('ទាញយកបានជោគជ័យ!', { id: 'export' });
    } catch { toast.error('មិនអាចទាញយកឯកសារបានទេ', { id: 'export' }); }
  };

  // ── របាយការណ៍ PDF ──
  // ❗ Backend (Workers) ផ្ញើ JSON មក មិនមែន PDF ទេ → យើងបង្ហាញជា A4 រួចបោះពុម្ព
  //    ("Save as PDF") ដើម្បីឱ្យអក្សរខ្មែរចេញត្រឹមត្រូវ ១០០%។
  const handleDownloadPDF = async (resultId) => {
    // បើកវីនដូជាមុន (synchronously) ដើម្បីកុំឱ្យ browser ទប់ស្កាត់ popup
    const preview = window.open('', '_blank');
    if (!preview) {
      toast.error('Browser បានទប់ស្កាត់ popup — សូមអនុញ្ញាត popup សម្រាប់គេហទំព័រនេះ', { duration: 6000 });
      return;
    }

    try {
      setPdfLoading(resultId);
      preview.document.write(
        '<p style="font-family:sans-serif;padding:24px">កំពុងបង្កើតរបាយការណ៍...</p>'
      );
      toast.loading('កំពុងបង្កើតរបាយការណ៍ PDF...', { id: 'pdf' });

      const data = await exportService.getExamResultReport(resultId);
      if (!data || !data.result) throw new Error('មិនមានទិន្នន័យលទ្ធផលប្រឡង');

      const win = printExamResultReport(data, preview);
      if (!win) throw new Error('មិនអាចបើកវីនដូរបាយការណ៍បានទេ');

      toast.success('របាយការណ៍រួចរាល់ — ជ្រើស "Save as PDF"', { id: 'pdf', duration: 5000 });
    } catch (error) {
      try { preview.close(); } catch { /* ignore */ }
      toast.error(
        error?.response?.data?.message || error?.message || 'មិនអាចបង្កើតរបាយការណ៍ PDF បានទេ',
        { id: 'pdf', duration: 6000 }
      );
    } finally {
      setPdfLoading(null);
    }
  };

  // 🔄 អនុញ្ញាតប្រឡងសា (retake) — ពីតារាងលទ្ធផលប្រឡង
  const handleOpenRetake = (row) => {
    setRetakeRow(row);
    setRetakeDays(7);
    setRetakeReason('');
  };

  const handleCloseRetake = () => {
    if (retakeSaving) return;
    setRetakeRow(null);
    setRetakeReason('');
  };

  const handleGrantRetake = async () => {
    if (!retakeRow) return;
    try {
      setRetakeSaving(true);
      const res = await examService.grantRetake(retakeRow.examId, {
        studentId: retakeRow.studentId,
        reason: retakeReason.trim() || null,
        days: retakeDays === '' ? 0 : Number(retakeDays),
      });
      toast.success(res?.message || 'បានអនុញ្ញាតប្រឡងសាដោយជោគជ័យ');
      setRetakeRow(null);
      setRetakeReason('');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'មិនអាចអនុញ្ញាតប្រឡងសាបានទេ', { duration: 6000 });
    } finally {
      setRetakeSaving(false);
    }
  };

  if (loading) return (
    <div className="text-center py-5">
      <div className="spinner-border text-primary" role="status" />
    </div>
  );

  return (
    <div className="fade-in">
      {/* Tabs */}
      <ul className="nav nav-tabs mb-4">
        {[
          { key: 'dashboard',           label: 'ផ្ទាំងរបាយការណ៍',  icon: <FaChartLine className="me-2" /> },
          { key: 'exam-results',        label: 'លទ្ធផលប្រឡង',      icon: <FaBook className="me-2" /> },
          { key: 'student-performance', label: 'ដំណើរការសិស្ស',     icon: <FaUsers className="me-2" /> },
          { key: 'subject-performance', label: 'ដំណើរការមុខវិជ្ជា',  icon: <FaBook className="me-2" /> },
          { key: 'top-students',        label: 'សិស្សពូកែ',         icon: <FaTrophy className="me-2" /> },
          { key: 'class-students',      label: 'សិស្សតាមថ្នាក់',    icon: <FaUsers className="me-2" /> },
        ].map(t => (
          <li className="nav-item" key={t.key}>
            <button className={`nav-link ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => setActiveTab(t.key)}>
              {t.icon}{t.label}
            </button>
          </li>
        ))}
      </ul>

      {/* ── Class Students (សិស្សតាមថ្នាក់) ── */}
      {activeTab === 'class-students' && (
        <>
          <div className="row mb-3">
            <div className="col-md-4 mb-2">
              <select className="form-select" value={selectedClass}
                onChange={e => setSelectedClass(e.target.value)}>
                <option value="all">— ថ្នាក់ទាំងអស់ ({classReport.totalStudents || 0} នាក់) —</option>
                {classReport.classes.map(cls => (
                  <option key={cls.id} value={cls.id}>{cls.name} ({cls.totalStudents} នាក់)</option>
                ))}
                {classReport.noClass > 0 && (
                  <option value="none">គ្មានថ្នាក់ ({classReport.noClass} នាក់)</option>
                )}
              </select>
            </div>
            <div className="col-md-5 mb-2">
              <input type="text" className="form-control"
                placeholder="ស្វែងរកឈ្មោះ / អ៊ីមែល / ឈ្មោះអ្នកប្រើ..."
                value={classSearch} onChange={e => setClassSearch(e.target.value)} />
            </div>
            <div className="col-md-3 mb-2 text-md-end">
              <button className="btn btn-outline-success w-100" onClick={handleExportClassStudents}>
                <FaFileExcel className="me-2" /> ទាញយក Excel
              </button>
            </div>
          </div>

          <div className="card shadow-sm">
            <div className="card-header bg-white d-flex justify-content-between align-items-center">
              <h6 className="mb-0"><FaUsers className="me-2" />បញ្ជីសិស្សតាមថ្នាក់</h6>
              <span className="badge bg-primary">បង្ហាញ {classStudentsList.length} នាក់</span>
            </div>
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-hover mb-0">
                  <thead className="table-light">
                    <tr>
                      <th style={{ width: 50 }}>#</th>
                      <th>ឈ្មោះពេញ</th>
                      <th>ឈ្មោះអ្នកប្រើ</th>
                      <th>អ៊ីមែល</th>
                      <th>ថ្នាក់</th>
                      <th>ស្ថានភាព</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classStudentsList.map((s, i) => (
                      <tr key={s.id}>
                        <td>{i + 1}</td>
                        <td><strong>{s.fullName}</strong></td>
                        <td>{s.username}</td>
                        <td>{s.email}</td>
                        <td><span className="badge bg-info text-dark">{getClassName(s.classId)}</span></td>
                        <td>
                          <span className={`badge ${s.isActive ? 'bg-success' : 'bg-secondary'}`}>
                            {s.isActive ? 'សកម្ម' : 'បិទ'}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {classStudentsList.length === 0 && (
                      <tr><td colSpan="6" className="text-center py-4 text-muted">មិនមានទិន្នន័យ</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── Dashboard ── */}
      {activeTab === 'dashboard' && (
        <>
          <div className="row mb-4">
            {[
              { label: 'សិស្សសរុប',    val: statistics.totalStudents,  icon: <FaUsers size={30} />,         color: 'primary' },
              { label: 'គ្រូបង្រៀនសរុប', val: statistics.totalTeachers, icon: <FaUsers size={30} />,         color: 'success' },
              { label: 'មុខវិជ្ជា',      val: statistics.totalSubjects,  icon: <FaBook size={30} />,          color: 'info'    },
              { label: 'សំណួរសរុប',     val: statistics.totalQuestions, icon: <FaQuestionCircle size={30} />, color: 'warning' },
            ].map((c, i) => (
              <div className="col-md-3 mb-3" key={i}>
                <div className={`card bg-${c.color} text-white`}>
                  <div className="card-body">
                    <div className="d-flex justify-content-between">
                      <div><h6>{c.label}</h6><h2 className="mb-0">{c.val || 0}</h2></div>
                      {c.icon}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="row">
            <div className="col-md-6 mb-4">
              <div className="card shadow-sm">
                <div className="card-header bg-white">
                  <h6 className="mb-0"><FaChartLine className="me-2" />ស្ថិតិប្រឡង</h6>
                </div>
                <div className="card-body">
                  <div className="mb-3"><label>ការប្រឡងសរុប: <strong>{statistics.totalExams || 0}</strong></label></div>
                  <div className="mb-3"><label>ការប្រឡងបានប្រឡងរួច: <strong>{statistics.totalCompletedExams || 0}</strong></label></div>
                  <div className="mb-3">
                    <label>ពិន្ទុមធ្យម: <strong>{toFixed(statistics.averageScore)}%</strong></label>
                    <div className="progress">
                      <div className="progress-bar bg-success"
                        style={{ width: `${parseFloat(statistics.averageScore || 0)}%` }}>
                        {toFixed(statistics.averageScore)}%
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="col-md-6 mb-4">
              <div className="card shadow-sm">
                <div className="card-header bg-white">
                  <h6 className="mb-0"><FaClock className="me-2" />សកម្មភាពថ្មីៗ</h6>
                </div>
                <div className="card-body p-0">
                  <div className="list-group list-group-flush">
                    {recentActivities.slice(0, 5).map((a, i) => (
                      <div key={i} className="list-group-item">
                        <small className="text-muted">{formatDate(a.createdAt)}</small>
                        <div>
                          {a.type === 'exam_completed'
                            ? <>📝 {a.studentName} បានប្រឡង {a.examTitle} បាន {toFixed(a.percentage)}%</>
                            : <>➕ បានបង្កើតការប្រឡង {a.examTitle}</>}
                        </div>
                      </div>
                    ))}
                    {recentActivities.length === 0 && (
                      <div className="list-group-item text-center">មិនមានសកម្មភាព</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="card shadow-sm">
            <div className="card-header bg-white">
              <h6 className="mb-0"><FaChartLine className="me-2" />ការវិភាគការប្រឡង</h6>
            </div>
            <div className="card-body p-0">
              <div className="table-responsive">
                <table className="table table-hover mb-0">
                  <thead className="table-light">
                    <tr><th>ការប្រឡង</th><th>ចំនួនដង</th><th>ជាប់</th><th>មធ្យម</th><th>ធ្លាក់</th><th>ពិន្ទុមធ្យម</th><th>ខ្ពស់បំផុត</th></tr>
                  </thead>
                  <tbody>
                    {examAnalytics.map((e, i) => (
                      <tr key={i}>
                        <td>{e.title}</td><td>{e.totalAttempts || 0}</td>
                        <td className="text-success">{e.passed || 0}</td>
                        <td className="text-warning">{e.average || 0}</td>
                        <td className="text-danger">{e.failed || 0}</td>
                        <td>{toFixed(e.averageScore)}%</td>
                        <td>{toFixed(e.highestScore)}%</td>
                      </tr>
                    ))}
                    {examAnalytics.length === 0 && (
                      <tr><td colSpan="7" className="text-center py-4 text-muted">មិនទាន់មានទិន្នន័យ</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ── Exam Results ── */}
      {activeTab === 'exam-results' && (
        <div className="card shadow-sm">
          <div className="card-header bg-white">
            <div className="d-flex justify-content-between align-items-center">
              <h6 className="mb-0"><FaBook className="me-2" />លទ្ធផលប្រឡង</h6>
              <button className="btn btn-success btn-sm" onClick={handleExportExamResults}>
                <FaFileExcel className="me-1" />ទាញយក Excel
              </button>
            </div>
            <div className="row mt-2">
              <div className="col-md-6">
                <select className="form-select form-select-sm" value={selectedExam}
                  onChange={e => setSelectedExam(e.target.value)}>
                  <option value="">ទាំងអស់</option>
                  {exams.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
                </select>
              </div>
            </div>
            <div className="small text-muted mt-2">
              💡 ដើម្បីឱ្យសិស្សប្រឡងម្ដងទៀត សូមចុចប៊ូតុង
              <span className="badge bg-warning text-dark mx-1">
                <FaRedo className="me-1" />ប្រឡងសា
              </span>
              នៅជួរ <strong>សកម្មភាព</strong> របស់សិស្សនោះ
            </div>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <thead className="table-light">
                  <tr>
                    <th>សិស្ស</th><th>អ៊ីមែល</th><th>ថ្នាក់</th>
                    <th>ការប្រឡង</th><th>ពិន្ទុ</th><th>ភាគរយ</th>
                    <th>ថ្ងៃប្រឡង</th>
                    <th style={{ width: 175 }}>សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody>
                  {examResults.map((r, i) => (
                    <tr key={i}>
                      <td>{r.studentName}</td>
                      <td>{r.studentEmail}</td>
                      <td><span className="badge bg-info text-dark">{r.className || '—'}</span></td>
                      <td>{r.examTitle}</td>
                      <td>{r.totalScore} / {r.totalPoints}</td>
                      <td>
                        <span className={`badge bg-${getScoreColor(r.percentage)}`}>
                          {toFixed(r.percentage)}%
                        </span>
                      </td>
                      <td>{formatDate(r.submittedAt)}</td>
                      {/* ✅ ប៊ូតុង PDF + ប្រឡងសា */}
                      <td>
                        <div className="d-flex gap-1">
                          <button
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => handleDownloadPDF(r.id)}
                            disabled={pdfLoading === r.id}
                            title="មើលរបាយការណ៍ / រក្សាទុកជា PDF"
                          >
                            {pdfLoading === r.id
                              ? <span className="spinner-border spinner-border-sm" />
                              : <><FaFilePdf /> PDF</>
                            }
                          </button>
                          <button
                            className="btn btn-sm btn-outline-warning text-nowrap"
                            onClick={() => handleOpenRetake(r)}
                            title="អនុញ្ញាតឱ្យសិស្សនេះប្រឡងសា"
                          >
                            <FaRedo className="me-1" />ប្រឡងសា
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {examResults.length === 0 && (
                    <tr><td colSpan="8" className="text-center py-4 text-muted">មិនទាន់មានទិន្នន័យ</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Student Performance ── */}
      {activeTab === 'student-performance' && (
        <div className="card shadow-sm">
          <div className="card-header bg-white">
            <div className="d-flex justify-content-between align-items-center">
              <h6 className="mb-0"><FaUsers className="me-2" />ដំណើរការសិស្ស</h6>
              <button className="btn btn-success btn-sm" onClick={handleExportStudentPerformance}>
                <FaFileExcel className="me-1" />ទាញយក Excel
              </button>
            </div>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <thead className="table-light">
                  <tr>
                    <th>សិស្ស</th><th>អ៊ីមែល</th><th>ថ្នាក់</th>
                    <th>ប្រឡងបាន</th><th>ពិន្ទុសរុប</th><th>ពិន្ទុអាចបាន</th><th>មធ្យម</th>
                  </tr>
                </thead>
                <tbody>
                  {studentPerformance.map((s, i) => (
                    <tr key={i}>
                      <td>{s.fullName}</td><td>{s.email}</td>
                      <td><span className="badge bg-info text-dark">{s.className || '—'}</span></td>
                      <td>{s.totalExamsTaken || 0}</td>
                      <td>{s.totalScore || 0}</td>
                      <td>{s.totalPossible || 0}</td>
                      <td>
                        <span className={`badge bg-${getScoreColor(s.averagePercentage)}`}>
                          {toFixed(s.averagePercentage)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                  {studentPerformance.length === 0 && (
                    <tr><td colSpan="7" className="text-center py-4 text-muted">មិនទាន់មានទិន្នន័យ</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Subject Performance ── */}
      {activeTab === 'subject-performance' && (
        <div className="card shadow-sm">
          <div className="card-header bg-white">
            <div className="d-flex justify-content-between align-items-center">
              <h6 className="mb-0"><FaBook className="me-2" />ដំណើរការមុខវិជ្ជា</h6>
              <button className="btn btn-success btn-sm" onClick={handleExportSubjectPerformance}>
                <FaFileExcel className="me-1" />ទាញយក Excel
              </button>
            </div>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <thead className="table-light">
                  <tr><th>មុខវិជ្ជា</th><th>ការប្រឡង</th><th>សិស្សចូលរួម</th><th>ពិន្ទុមធ្យម</th></tr>
                </thead>
                <tbody>
                  {subjectPerformance.map((s, i) => (
                    <tr key={i}>
                      <td>{s.subjectName}</td>
                      <td>{s.totalExams || 0}</td>
                      <td>{s.totalStudents || 0}</td>
                      <td>
                        <span className={`badge bg-${getScoreColor(s.averageScore)}`}>
                          {toFixed(s.averageScore)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                  {subjectPerformance.length === 0 && (
                    <tr><td colSpan="4" className="text-center py-4 text-muted">មិនទាន់មានទិន្នន័យ</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Top Students ── */}
      {activeTab === 'top-students' && (
        <div className="card shadow-sm">
          <div className="card-header bg-white">
            <h6 className="mb-0"><FaTrophy className="me-2 text-warning" />សិស្សពូកែប្រចាំប្រព័ន្ធ</h6>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table table-hover mb-0">
                <thead className="table-light">
                  <tr>
                    <th>#</th><th>សិស្ស</th><th>អ៊ីមែល</th><th>ថ្នាក់</th>
                    <th>ចំនួនប្រឡង</th><th>ពិន្ទុមធ្យម</th><th>ពិន្ទុខ្ពស់</th>
                  </tr>
                </thead>
                <tbody>
                  {topStudents.map((s, i) => (
                    <tr key={i}>
                      <td>{i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</td>
                      <td><strong>{s.fullName}</strong></td>
                      <td>{s.email}</td>
                      <td><span className="badge bg-info text-dark">{s.className || '—'}</span></td>
                      <td>{s.examsTaken || 0}</td>
                      <td>
                        <span className={`badge bg-${getScoreColor(s.averageScore)}`}>
                          {toFixed(s.averageScore)}%
                        </span>
                      </td>
                      <td>{toFixed(s.bestScore)}%</td>
                    </tr>
                  ))}
                  {topStudents.length === 0 && (
                    <tr><td colSpan="7" className="text-center py-4 text-muted">មិនទាន់មានទិន្នន័យ</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* Modal — អនុញ្ញាតប្រឡងសា (Retake) */}
      {retakeRow && (
        <div className="modal show d-block" tabIndex="-1"
          style={{ backgroundColor: 'rgba(0,0,0,0.5)', overflowY: 'auto' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title">
                  <FaRedo className="me-2 text-warning" />អនុញ្ញាតប្រឡងសា
                </h5>
                <button type="button" className="btn-close" onClick={handleCloseRetake}></button>
              </div>
              <div className="modal-body">
                <div className="alert alert-light border small mb-3">
                  <div><strong>សិស្ស៖</strong> {retakeRow.studentName}</div>
                  <div><strong>ការប្រឡង៖</strong> {retakeRow.examTitle}</div>
                  <div><strong>ពិន្ទុបច្ចុប្បន្ន៖</strong> {toFixed(retakeRow.percentage)}%</div>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-bold">ចំនួនថ្ងៃផុតកំណត់</label>
                  <input type="number" min="0" className="form-control"
                    value={retakeDays} onChange={(e) => setRetakeDays(e.target.value)} />
                  <div className="form-text">0 = គ្មានកំណត់ថ្ងៃ</div>
                </div>
                <div className="mb-2">
                  <label className="form-label small fw-bold">មូលហេតុ (ស្រេចចិត្ត)</label>
                  <textarea className="form-control" rows="2" value={retakeReason}
                    onChange={(e) => setRetakeReason(e.target.value)}
                    placeholder="ឧ. សិស្សឈឺ / បញ្ហាអ៊ីនធឺណិត" />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={handleCloseRetake}
                  disabled={retakeSaving}>បិទ</button>
                <button type="button" className="btn btn-warning" onClick={handleGrantRetake}
                  disabled={retakeSaving}>
                  {retakeSaving
                    ? <span className="spinner-border spinner-border-sm me-2" />
                    : <FaRedo className="me-2" />}
                  អនុញ្ញាតប្រឡងសា
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Reports;