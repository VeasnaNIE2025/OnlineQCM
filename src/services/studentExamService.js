import api from './api';

// ✅ Timeout — បើ internet "គាំង" (គ្មានចម្លើយត្រឡប់មកវិញ) request នឹងបរាជ័យ
//    ក្នុងរយៈពេលកំណត់ ជំនួសឱ្យព្យួររហូតដល់ browser កាត់ខ្លួនឯង (អាចយូររាប់នាទី)
const DETAILS_TIMEOUT = 20000; // 20 វិនាទី
const SUBMIT_TIMEOUT = 25000; // 25 វិនាទី (submit ធ្ងន់ជាង)

// Get available exams for student
const getAvailableExams = async () => {
  const response = await api.get('/student/exams');
  return response.data;
};

// Get exam details with questions
const getExamDetails = async (examId) => {
  const response = await api.get(`/student/exams/${examId}`, { timeout: DETAILS_TIMEOUT });
  return response.data;
};

// Submit exam answers
const submitExam = async (examId, answers) => {
  const response = await api.post(
    `/student/exams/${examId}/submit`,
    { answers },
    { timeout: SUBMIT_TIMEOUT }
  );
  return response.data;
};

// Get student results history
const getMyResults = async () => {
  const response = await api.get('/student/results');
  return response.data;
};

// Get specific result
const getResultById = async (resultId) => {
  const response = await api.get(`/student/results/${resultId}`);
  return response.data;
};

export default { getAvailableExams, getExamDetails, submitExam, getMyResults, getResultById };