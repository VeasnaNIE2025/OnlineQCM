import React, { useState, useEffect, useRef } from 'react';
import {
  FaEdit, FaTrash, FaPlus, FaSearch,
  FaUserGraduate, FaChalkboardTeacher, FaUserShield,
  FaToggleOn, FaToggleOff, FaFileExcel, FaUpload, FaDownload, FaCheckCircle
} from 'react-icons/fa';
import * as XLSX from 'xlsx';
import * as bcrypt from 'bcryptjs';
import toast from 'react-hot-toast';
import userService from '../../services/userService';
import api from '../../services/api';

const UserManagement = () => {
  const [users, setUsers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0 });
  const [importResult, setImportResult] = useState(null); // { message, totalRows, success[], errors[] }
  const [classFilter, setClassFilter] = useState('all');
  const fileInputRef = useRef(null);

  const [formData, setFormData] = useState({
    username: '', email: '', password: '',
    fullName: '', role: 'student', classId: '', isActive: true
  });

  useEffect(() => {
    loadUsers();
    loadClasses();
  }, []);

  const loadUsers = async () => {
    try {
      setLoading(true);
      const data = await userService.getUsers();
      setUsers(data);
    } catch {
      toast.error('មិនអាចផ្ទុកទិន្នន័យអ្នកប្រើប្រាស់បានទេ');
    } finally {
      setLoading(false);
    }
  };

  const loadClasses = async () => {
    try {
      const res = await api.get('/classes');
      setClasses(res.data);
    } catch { /* silent */ }
  };

  const getRoleIcon = (role) => {
    if (role === 'admin') return <FaUserShield className="text-danger me-1" />;
    if (role === 'teacher') return <FaChalkboardTeacher className="text-success me-1" />;
    return <FaUserGraduate className="text-primary me-1" />;
  };

  const getRoleText = (role) => {
    if (role === 'admin') return 'អ្នកគ្រប់គ្រង';
    if (role === 'teacher') return 'គ្រូបង្រៀន';
    return 'សិស្ស';
  };

  const handleOpenModal = (user = null) => {
    if (user) {
      setEditingUser(user);
      setFormData({
        username: user.username || '',
        email: user.email || '',
        password: '',
        fullName: user.fullName || '',
        role: user.role || 'student',
        classId: user.classId || '',
        isActive: user.isActive
      });
    } else {
      setEditingUser(null);
      setFormData({ username: '', email: '', password: '', fullName: '', role: 'student', classId: '', isActive: true });
    }
    setShowModal(true);
  };

  const handleCloseModal = () => {
    setShowModal(false);
    setEditingUser(null);
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
      ...(name === 'role' && value !== 'student' ? { classId: '' } : {})
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.username || !formData.email || !formData.fullName) {
      toast.error('សូមបំពេញព័ត៌មានឲ្យបានពេញលេញ');
      return;
    }
    if (!editingUser && !formData.password) {
      toast.error('សូមបញ្ចូលពាក្យសម្ងាត់');
      return;
    }
    try {
      const payload = { ...formData };
      if (!payload.password) delete payload.password;
      if (payload.role !== 'student') payload.classId = null;

      if (editingUser) {
        await userService.updateUser(editingUser.id, payload);
        toast.success('កែប្រែអ្នកប្រើប្រាស់បានជោគជ័យ');
      } else {
        await userService.createUser(payload);
        toast.success('បង្កើតអ្នកប្រើប្រាស់ថ្មីបានជោគជ័យ');
      }
      loadUsers();
      handleCloseModal();
    } catch (error) {
      toast.error(error.response?.data?.message || 'មានបញ្ហា សូមព្យាយាមម្តងទៀត');
    }
  };

  const handleToggleStatus = async (user) => {
    try {
      await userService.updateUser(user.id, { ...user, isActive: !user.isActive });
      toast.success(`បាន${user.isActive ? 'បិទ' : 'បើក'}គណនី ${user.fullName}`);
      loadUsers();
    } catch {
      toast.error('មិនអាចប្តូរស្ថានភាពបានទេ');
    }
  };

  const handleDelete = async (id, name) => {
    if (window.confirm(`តើអ្នកពិតជាចង់លុបអ្នកប្រើប្រាស់ "${name}" មែនទេ?`)) {
      try {
        await userService.deleteUser(id);
        toast.success('លុបអ្នកប្រើប្រាស់បានជោគជ័យ');
        loadUsers();
      } catch {
        toast.error('មិនអាចលុបអ្នកប្រើប្រាស់បានទេ');
      }
    }
  };

  // ✅ ទាញសារ error ពី response (គាំទ្រទាំង JSON និង Blob ព្រោះ template ใช้ responseType: 'blob')
  const getErrorMessage = async (error, fallback) => {
    // 503 = Cloudflare Worker លើស CPU/time limit (ឬ server មិនអាចបម្រើបាន)
    if (error?.response?.status === 503) {
      return `${fallback} — server មិនអាចដំណើរការបាន (503) សូមបំបែកឯកសារជាក្រុមតូច រួចព្យាយាមម្តងទៀត`;
    }
    const data = error?.response?.data;
    if (!data) {
      // គ្មាន response = ការតភ្ជាប់បរាជ័យ (Network Error) — បង្ហាញសារដែលអានបាន
      if (error?.code === 'ERR_NETWORK') {
        return `${fallback} — server មិនឆ្លើយតប (អាច 503: លើស CPU limit ឬ network ដាច់) សូមព្យាយាមម្តងទៀត`;
      }
      return error?.message || fallback;
    }
    if (typeof data === 'string') return data;
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      try {
        const text = await data.text();
        const parsed = JSON.parse(text);
        return parsed?.message || fallback;
      } catch {
        return fallback;
      }
    }
    return data.message || fallback;
  };

  // 📥 Export template — បង្កើតនៅ browser (មិនរត់ xlsx ក្នុង Worker → គ្មាន 503)
  const handleDownloadTemplate = () => {
    try {
      const wb = XLSX.utils.book_new();

      // ── Sheet 1: Template ──────────────────────────────
      const templateData = [
        ['username', 'email', 'password', 'fullName', 'role', 'classId', 'isActive'],
        ['student01', 'student01@school.com', '123456', 'សុខ វុទ្ធី', 'student', 1, 1],
        ['teacher01', 'teacher01@school.com', '123456', 'គ្រូ សុភា', 'teacher', '', 1],
      ];
      const templateSheet = XLSX.utils.aoa_to_sheet(templateData);
      templateSheet['!cols'] = [
        { wch: 15 }, { wch: 25 }, { wch: 12 },
        { wch: 20 }, { wch: 10 }, { wch: 10 }, { wch: 10 },
      ];
      XLSX.utils.book_append_sheet(wb, templateSheet, 'Template');

      // ── Sheet 2: Classes Reference ─────────────────────
      const classData = [
        ['classId', 'ឈ្មោះថ្នាក់'],
        ...classes.map(c => [c.id, c.name]),
      ];
      const classSheet = XLSX.utils.aoa_to_sheet(classData);
      classSheet['!cols'] = [{ wch: 10 }, { wch: 15 }];
      XLSX.utils.book_append_sheet(wb, classSheet, 'Classes');

      // ── Sheet 3: Instructions ──────────────────────────
      const instructions = [
        ['ការណែនាំការបំពេញទិន្នន័យ'],
        [''],
        ['Column', 'ការណែនាំ', 'ចាំបាច់'],
        ['username', 'ឈ្មោះអ្នកប្រើប្រាស់ (មិនអាចដូចគ្នា)', 'បាទ/ចាស'],
        ['email', 'អ៊ីមែល (មិនអាចដូចគ្នា)', 'បាទ/ចាស'],
        ['password', 'ពាក្យសម្ងាត់ (យ៉ាងតិច 6 តួ)', 'បាទ/ចាស'],
        ['fullName', 'ឈ្មោះពេញ (ភាសាខ្មែរ ឬ អង់គ្លេស)', 'បាទ/ចាស'],
        ['role', 'student / teacher / admin', 'បាទ/ចាស'],
        ['classId', 'ID ថ្នាក់ (មើលក្នុង Sheet "Classes") — សម្រាប់ student ប៉ុណ្ណោះ', 'អត់'],
        ['isActive', '1 = សកម្ម, 0 = បិទ', 'អត់ (default: 1)'],
        [''],
        ['ចំណាំ', 'អាច import បានត្រឹម 300 ជួរក្នុងមួយដង (បើច្រើន សូមបំបែកជាច្រើនឯកសារ)', ''],
      ];
      const instrSheet = XLSX.utils.aoa_to_sheet(instructions);
      instrSheet['!cols'] = [{ wch: 12 }, { wch: 55 }, { wch: 15 }];
      XLSX.utils.book_append_sheet(wb, instrSheet, 'ការណែនាំ');

      XLSX.writeFile(wb, 'user_import_template.xlsx');
      toast.success('ទាញយក template បានជោគជ័យ');
    } catch {
      toast.error('មិនអាចទាញយក template បានទេ');
    }
  };

  // 📤 Import Excel
  // ⚡ Cloudflare Workers Free = CPU limit 10ms/request → បើ server parse Excel ឬ bcrypt hash
  // នោះ request នឹង 503 (គ្មាន CORS header → browser រាយ net::ERR_FAILED / CORS error)
  // ✅ ដូច្នេះ browser អាន Excel + hash password ស្រាប់ រួចផ្ញើទៅ /users/import-batch ជា batch តូចៗ
  const BCRYPT_ROUNDS = 10;      // ដូច backend (login ដំណើរការធម្មតា)
  const IMPORT_BATCH_SIZE = 20;  // ចំនួនជួរ/request — ត្រូវនឹង limit 25 របស់ backend

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // អនុញ្ញាតឱ្យជ្រើសឯកសារដូចគ្នាម្តងទៀត
    if (!file) return;

    setImporting(true);
    setImportProgress({ done: 0, total: 0 });
    let done = 0;

    try {
      // ១) អាន Excel នៅ browser (មិនផ្ញើឯកសារទៅ server → គ្មាន CPU លើ Worker)
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      if (!sheet) throw new Error('មិនឃើញ Sheet ក្នុងឯកសារ');

      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if (rows.length === 0) throw new Error('មិនមានទិន្នន័យក្នុងឯកសារ');
      if (rows.length > 300) throw new Error('អាច import បានត្រឹម 300 ជួរក្នុងមួយដង សូមបំបែកឯកសារ');

      const total = rows.length;
      setImportProgress({ done: 0, total });

      // ២) hash ពាក្យសម្ងាត់ (cache: លេខសម្ងាត់ដូចគ្នា → hash តែម្តង)
      const hashCache = new Map();
      const records = [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] || {};
        const password = String(row.password ?? '').trim();
        if (!hashCache.has(password)) {
          hashCache.set(password, password ? await bcrypt.hash(password, BCRYPT_ROUNDS) : '');
        }
        records.push({
          row: i + 2, // +2 ព្រោះជួរទី 1 ជា header
          username: String(row.username ?? '').trim(),
          email: String(row.email ?? '').trim(),
          fullName: String(row.fullName ?? '').trim(),
          role: String(row.role ?? '').trim(),
          classId: row.classId ?? '',
          className: String(row.className ?? '').trim(),
          isActive: row.isActive ?? 1,
          passwordLength: password.length,
          passwordHash: hashCache.get(password),
        });
        setImportProgress({ done: 0, total, phase: 'hash', hashed: i + 1 });
        // បញ្ចេញ UI thread ម្តងម្កាល ដើម្បីកុំឱ្យ browser គាំងពេល hash ច្រើន
        if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
      }

      // ៣) ផ្ញើជា batch តូចៗ (backend query 2 ដង + insert 1 ដង ក្នុងមួយ batch)
      // សាកម្តងទៀត (1 ដង) បើ network ដាច់បណ្តោះអាសន្ន — មិនឱ្យ import ខូចកណ្តាល
      const sendBatch = async (chunk, attempt = 0) => {
        try {
          return await userService.importUsersBatch(chunk);
        } catch (err) {
          const retryable = !err?.response || err?.code === 'ERR_NETWORK' || err?.response?.status === 503;
          if (attempt < 1 && retryable) {
            await new Promise(r => setTimeout(r, 800));
            return sendBatch(chunk, attempt + 1);
          }
          throw err;
        }
      };

      const success = [];
      const errors = [];
      for (let start = 0; start < records.length; start += IMPORT_BATCH_SIZE) {
        const chunk = records.slice(start, start + IMPORT_BATCH_SIZE);
        const result = await sendBatch(chunk);
        success.push(...(result.details?.success || []));
        errors.push(...(result.details?.errors || []));
        done = Math.min(start + IMPORT_BATCH_SIZE, total);
        setImportProgress({ done, total });
      }

      setImportResult({
        message: `ជោគជ័យ ${success.length} នាក់, បរាជ័យ ${errors.length}`,
        totalRows: total,
        success,
        errors,
      });
      if (errors.length === 0) {
        toast.success(`បញ្ចូលជោគជ័យ ${success.length} នាក់`);
      } else {
        toast.error(`${errors.length} ជួរមិនអាច import បាន — មើលបញ្ជីលម្អិតខាងក្រោម`, { duration: 6000 });
      }
      loadUsers();
    } catch (error) {
      // បើដាច់កណ្តាល បង្ហាញថាចូលរួចប៉ុន្មានជួរ (ដើម្បីកុំ import ស្ទួន)
      const partial = done > 0 ? ` (បានដំណើរការ ${done} ជួរ — សូមពិនិត្យបញ្ជីមុន import ម្តងទៀត)` : '';
      toast.error(`${await getErrorMessage(error, 'បរាជ័យក្នុងការ import')}${partial}`, { duration: 8000 });
      if (done > 0) loadUsers();
    } finally {
      setImporting(false);
    }
  };

  // 🧾 ទាញយកបញ្ជីជួរដែល import បរាជ័យ (ដើម្បីដឹងថាបាត់សិស្សណា)
  const handleExportImportErrors = () => {
    try {
      const errors = importResult?.errors || [];
      const rows = errors.map(err => ({
        'ជួរក្នុង Excel': err.row,
        'ឈ្មោះពេញ': err.fullName || '',
        'ឈ្មោះអ្នកប្រើ': err.username || '',
        'អ៊ីមែល': err.email || '',
        'មូលហេតុ': err.error || '',
      }));
      if (!rows.length) {
        rows.push({ 'ជួរក្នុង Excel': '', 'ឈ្មោះពេញ': 'គ្មានជួរបរាជ័យ', 'ឈ្មោះអ្នកប្រើ': '', 'អ៊ីមែល': '', 'មូលហេតុ': '' });
      }
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'ជួរបរាជ័យ');
      XLSX.writeFile(wb, `import_បរាជ័យ_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success('ទាញយកបញ្ជីបរាជ័យបានជោគជ័យ');
    } catch {
      toast.error('មិនអាចទាញយកឯកសារបានទេ');
    }
  };

  const filteredUsers = users.filter(u => {
    // 🏫 តម្រងតាមថ្នាក់
    if (classFilter === 'none') {
      if (u.classId) return false;
    } else if (classFilter !== 'all' && String(u.classId) !== String(classFilter)) {
      return false;
    }
    return (
      u.fullName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.username?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email?.toLowerCase().includes(searchTerm.toLowerCase())
    );
  });

  if (loading) {
    return (
      <div className="text-center py-5">
        <div className="spinner-border text-primary" role="status" />
        <p className="mt-2">កំពុងផ្ទុកទិន្នន័យ...</p>
      </div>
    );
  }

  return (
    <div className="fade-in">
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h3 className="mb-1">👥 គ្រប់គ្រងអ្នកប្រើប្រាស់</h3>
          <p className="text-muted">គ្រប់គ្រងសិស្ស គ្រូបង្រៀន និងអ្នកគ្រប់គ្រងប្រព័ន្ធ</p>
        </div>
        <div className="d-flex gap-2">
          <button className="btn btn-outline-success" onClick={handleDownloadTemplate}>
            <FaFileExcel className="me-2" /> ទាញយក Template
          </button>
          <button
            className="btn btn-outline-info"
            onClick={() => fileInputRef.current.click()}
            disabled={importing}
          >
            {importing ? (
              <>
                <span className="spinner-border spinner-border-sm me-2" role="status" />
                {importProgress.total === 0
                  ? 'កំពុងអានឯកសារ...'
                  : importProgress.phase === 'hash'
                    ? `កំពុងរៀបចំ ${importProgress.hashed || 0}/${importProgress.total}`
                    : `កំពុង import ${importProgress.done}/${importProgress.total}`}
              </>
            ) : (
              <><FaUpload className="me-2" /> Import Excel</>
            )}
          </button>
          <input
            type="file"
            ref={fileInputRef}
            style={{ display: 'none' }}
            accept=".xlsx, .xls"
            onChange={handleFileChange}
            disabled={importing}
          />
          <button className="btn btn-primary" onClick={() => handleOpenModal()}>
            <FaPlus className="me-2" /> បន្ថែមអ្នកប្រើប្រាស់ថ្មី
          </button>
        </div>
      </div>

      {/* Search bar + class filter */}
      <div className="card shadow-sm mb-4">
        <div className="card-body">
          <div className="row g-2">
            <div className="col-md-8">
              <div className="input-group">
                <span className="input-group-text bg-white"><FaSearch className="text-muted" /></span>
                <input
                  type="text"
                  className="form-control"
                  placeholder="ស្វែងរកតាមឈ្មោះ អ៊ីមែល ឬឈ្មោះអ្នកប្រើប្រាស់..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                />
              </div>
            </div>
            <div className="col-md-4">
              <select
                className="form-select"
                value={classFilter}
                onChange={e => setClassFilter(e.target.value)}
              >
                <option value="all">— ថ្នាក់ទាំងអស់ —</option>
                {classes.map(cls => (
                  <option key={cls.id} value={cls.id}>{cls.name}</option>
                ))}
                <option value="none">គ្មានថ្នាក់</option>
              </select>
            </div>
          </div>
          <p className="text-muted small mb-0 mt-2">
            បង្ហាញ <strong>{filteredUsers.length}</strong> / {users.length} នាក់
          </p>
        </div>
      </div>

      {/* Users table */}
      <div className="card shadow-sm">
        <div className="card-body p-0">
          <div className="table-responsive">
            <table className="table table-hover mb-0">
              <thead className="table-light">
                <tr>
                  <th style={{ width: 50 }}>#</th>
                  <th>ឈ្មោះពេញ</th>
                  <th>ឈ្មោះអ្នកប្រើ</th>
                  <th>អ៊ីមែល</th>
                  <th>តួនាទី</th>
                  <th>ថ្នាក់</th>
                  <th>ស្ថានភាព</th>
                  <th style={{ width: 120 }}>សកម្មភាព</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="text-center py-5 text-muted">
                      <FaUserGraduate size={50} className="mb-2" />
                      <p>មិនមានទិន្នន័យ</p>
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user, index) => (
                    <tr key={user.id}>
                      <td>{index + 1}</td>
                      <td><strong>{user.fullName}</strong></td>
                      <td>{user.username}</td>
                      <td>{user.email}</td>
                      <td>
                        <span className="badge bg-light text-dark">
                          {getRoleIcon(user.role)} {getRoleText(user.role)}
                        </span>
                      </td>
                      <td>
                        {user.role === 'student' ? (
                          <span className="badge bg-info text-dark">
                            {/* ✅ Worker ផ្ញើ className (flat) — Sequelize ផ្ញើ Class.name (nested) */}
                            {user.Class?.name || user.className || '—'}
                          </span>
                        ) : (
                          <span className="text-muted small">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${user.isActive ? 'bg-success' : 'bg-secondary'}`}>
                          {user.isActive ? 'សកម្ម' : 'បិទ'}
                        </span>
                      </td>
                      <td>
                        <div className="btn-group">
                          <button
                            className="btn btn-sm btn-outline-primary"
                            onClick={() => handleOpenModal(user)}
                            title="កែប្រែ"
                          >
                            <FaEdit />
                          </button>
                          <button
                            className="btn btn-sm btn-outline-warning"
                            onClick={() => handleToggleStatus(user)}
                            title={user.isActive ? 'បិទ' : 'បើក'}
                          >
                            {user.isActive ? <FaToggleOff /> : <FaToggleOn />}
                          </button>
                          <button
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => handleDelete(user.id, user.fullName)}
                            disabled={user.role === 'admin'}
                            title={user.role === 'admin' ? 'មិនអាចលុប Admin' : 'លុប'}
                          >
                            <FaTrash />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal Form */}
      {showModal && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title">
                  {editingUser ? '✏️ កែប្រែអ្នកប្រើប្រាស់' : '➕ បន្ថែមអ្នកប្រើប្រាស់ថ្មី'}
                </h5>
                <button type="button" className="btn-close" onClick={handleCloseModal} />
              </div>
              <form onSubmit={handleSubmit}>
                <div className="modal-body">
                  <div className="mb-3">
                    <label className="form-label">ឈ្មោះពេញ <span className="text-danger">*</span></label>
                    <input type="text" className="form-control" name="fullName" value={formData.fullName} onChange={handleChange} required placeholder="បញ្ចូលឈ្មោះពេញ" />
                  </div>
                  <div className="mb-3">
                    <label className="form-label">ឈ្មោះអ្នកប្រើប្រាស់ <span className="text-danger">*</span></label>
                    <input type="text" className="form-control" name="username" value={formData.username} onChange={handleChange} required placeholder="ជ្រើសរើសឈ្មោះអ្នកប្រើប្រាស់" />
                  </div>
                  <div className="mb-3">
                    <label className="form-label">អ៊ីមែល <span className="text-danger">*</span></label>
                    <input type="email" className="form-control" name="email" value={formData.email} onChange={handleChange} required placeholder="example@email.com" />
                  </div>
                  <div className="mb-3">
                    <label className="form-label">
                      {editingUser ? 'ពាក្យសម្ងាត់ថ្មី (ទុកចាស់បើមិនចង់ប្តូរ)' : 'ពាក្យសម្ងាត់'}
                    </label>
                    <input type="password" className="form-control" name="password" value={formData.password} onChange={handleChange} required={!editingUser} placeholder={editingUser ? 'បញ្ចូលពាក្យសម្ងាត់ថ្មី' : 'បញ្ចូលពាក្យសម្ងាត់'} />
                  </div>
                  <div className="mb-3">
                    <label className="form-label">តួនាទី</label>
                    <select className="form-select" name="role" value={formData.role} onChange={handleChange}>
                      <option value="student">សិស្ស</option>
                      <option value="teacher">គ្រូបង្រៀន</option>
                      <option value="admin">អ្នកគ្រប់គ្រង</option>
                    </select>
                  </div>
                  {formData.role === 'student' && (
                    <div className="mb-3">
                      <label className="form-label">ថ្នាក់</label>
                      <select className="form-select" name="classId" value={formData.classId} onChange={handleChange}>
                        <option value="">— មិនទាន់ assign ថ្នាក់ —</option>
                        {classes.map(cls => (
                          <option key={cls.id} value={cls.id}>{cls.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="mb-3 form-check">
                    <input type="checkbox" className="form-check-input" name="isActive" checked={formData.isActive} onChange={handleChange} />
                    <label className="form-check-label">សកម្ម (អនុញ្ញាតឱ្យចូលប្រើប្រាស់)</label>
                  </div>
                </div>
                <div className="modal-footer">
                  <button type="button" className="btn btn-secondary" onClick={handleCloseModal}>បោះបង់</button>
                  <button type="submit" className="btn btn-primary">{editingUser ? 'រក្សាទុក' : 'បង្កើត'}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* 📋 Import result modal — បង្ហាញជួរដែលមិនចូល ដើម្បីដឹងថាបាត់សិស្សណា */}
      {importResult && (
        <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <div className="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title">📋 លទ្ធផល Import</h5>
                <button type="button" className="btn-close" onClick={() => setImportResult(null)} />
              </div>
              <div className="modal-body">
                <div className="row g-2 mb-3">
                  <div className="col-4">
                    <div className="border rounded p-2 text-center">
                      <div className="text-muted small">ជួរសរុប</div>
                      <div className="h5 mb-0">{importResult.totalRows}</div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="border rounded p-2 text-center">
                      <div className="text-muted small">ជោគជ័យ</div>
                      <div className="h5 mb-0 text-success">{importResult.success.length}</div>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="border rounded p-2 text-center">
                      <div className="text-muted small">បរាជ័យ</div>
                      <div className="h5 mb-0 text-danger">{importResult.errors.length}</div>
                    </div>
                  </div>
                </div>

                {importResult.errors.length === 0 ? (
                  <div className="alert alert-success mb-0">
                    <FaCheckCircle className="me-2" />សិស្សទាំងអស់ចូលគ្រប់ 🎉
                  </div>
                ) : (
                  <>
                    <div className="alert alert-warning py-2">
                      ជួរខាងក្រោមមិនចូល។ សូមកែឯកសារ Excel តាមមូលហេតុ រួច import ម្តងទៀត
                      — ជួរដែលចូលរួចនឹងបង្ហាញ «មានរួចហើយ» ហើយជួរដែលនៅសល់នឹងចូលជាក្រុមតែម្តង។
                    </div>
                    <div className="table-responsive" style={{ maxHeight: 320 }}>
                      <table className="table table-sm table-bordered mb-0">
                        <thead className="table-light">
                          <tr>
                            <th style={{ width: 70 }}>ជួរ</th>
                            <th>ឈ្មោះ / Username</th>
                            <th>អ៊ីមែល</th>
                            <th>មូលហេតុ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importResult.errors.map((err, i) => (
                            <tr key={i}>
                              <td>{err.row}</td>
                              <td>{err.fullName || err.username || '—'}</td>
                              <td className="small">{err.email || '—'}</td>
                              <td className="small text-danger">{err.error}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-outline-success" onClick={handleExportImportErrors}>
                  <FaDownload className="me-2" /> ទាញយកបញ្ជីបរាជ័យ (Excel)
                </button>
                <button className="btn btn-primary" onClick={() => setImportResult(null)}>បិទ</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserManagement;