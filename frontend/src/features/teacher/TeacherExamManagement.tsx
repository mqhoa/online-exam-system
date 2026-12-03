import { useEffect, useState } from 'react'
import { examApi, type ClassView, type ExamView } from '../exam/examApi'

type BankQuestion = { id: number; content: string; questionType: string; topic?: string; difficulty?: 'EASY' | 'MEDIUM' | 'HARD'; options: { id: number; content: string; correct: boolean; position: number }[] }
const localDateTime = (hoursFromNow: number) => {
  const date = new Date(Date.now() + hoursFromNow * 3600000)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

export function TeacherExamManagement() {
  const [exams, setExams] = useState<ExamView[]>([])
  const [questions, setQuestions] = useState<BankQuestion[]>([])
  const [groups, setGroups] = useState<Array<{ id: number; name: string; subjectCode: string }>>([])
  const [classes, setClasses] = useState<ClassView[]>([])
  const [classId, setClassId] = useState<number | null>(null)
  const [groupId, setGroupId] = useState(1)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [duration, setDuration] = useState(45)
  const [pin, setPin] = useState('')
  const [startTime, setStartTime] = useState(localDateTime(1))
  const [endTime, setEndTime] = useState(localDateTime(3))
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [randomized, setRandomized] = useState(false)
  const [questionCount, setQuestionCount] = useState(10)
  const [variantCount, setVariantCount] = useState(4)
  const [matrix, setMatrix] = useState({ easy: 30, medium: 50, hard: 20 })
  const [answerPolicy, setAnswerPolicy] = useState<'HIDDEN' | 'AFTER_EXAM_END' | 'IMMEDIATELY_AFTER_SUBMISSION'>('HIDDEN')
  const [passingScore10, setPassingScore10] = useState(5)
  const [editing, setEditing] = useState<ExamView | null>(null)
  const [status, setStatus] = useState('ALL')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function refresh() {
    setExams(await examApi.list())
  }
  useEffect(() => {
    void refresh().catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được kỳ thi'))
    examApi.groups().then((items) => { setGroups(items); if (items[0]) setGroupId(items[0].id) })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được nhóm giảng viên'))
  }, [])
  useEffect(() => { examApi.classes().then(setClasses).catch(() => setClasses([])) }, [])
  useEffect(() => {
    fetch(`/api/questions?teacherGroupId=${groupId}`, { credentials: 'include' })
      .then(async (r) => { if (!r.ok) throw new Error('Không tải được câu hỏi trong nhóm'); return r.json() as Promise<BankQuestion[]> })
      .then(setQuestions).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được câu hỏi'))
  }, [groupId])

  function openCreate() {
    setEditing(null); setTitle(''); setDescription(''); setDuration(45); setPin(String(Math.floor(100000 + Math.random() * 900000)))
    setStartTime(localDateTime(1)); setEndTime(localDateTime(3)); setSelectedIds([]); setRandomized(false); setQuestionCount(10); setVariantCount(4); setMatrix({easy:30,medium:50,hard:20}); setAnswerPolicy('HIDDEN'); setPassingScore10(5); setClassId(null); setError('')
  }
  function openEdit(exam: ExamView) {
    setEditing(exam); setTitle(exam.title); setDescription(exam.description ?? ''); setDuration(exam.durationMinutes)
    setPin(exam.pin ?? ''); setStartTime(toLocalInput(exam.startTime)); setEndTime(toLocalInput(exam.endTime));
    setGroupId(exam.teacherGroupId); setSelectedIds(exam.questions.map((q) => q.id)); setError('')
    setRandomized(Boolean(exam.randomizationConfig)); setQuestionCount(exam.randomizationConfig?.questionCount ?? exam.totalQuestionCount)
    setVariantCount(exam.randomizationConfig?.variantCount ?? 4); setMatrix(exam.randomizationConfig?.matrix ?? {easy:30,medium:50,hard:20})
    setAnswerPolicy(exam.answerReleasePolicy ?? 'HIDDEN'); setPassingScore10(exam.passingScore10 ?? 5)
    setClassId(exam.classId ?? null)
  }
  const selectedQuestions = questions.filter((q) => selectedIds.includes(q.id))
  const selectedTopics = [...new Set(selectedQuestions.map((q) => q.topic?.trim() || 'Chung'))]
  function payload() {
    return { teacherGroupId: groupId, title, description, startTime: new Date(startTime).toISOString(),
      endTime: new Date(endTime).toISOString(), durationMinutes: duration, pin,
      questions: selectedIds.map((questionId) => ({ questionId, score: 1 })),
      randomizationConfig: randomized ? { topics: selectedTopics, questionCount, variantCount, matrix } : null,
      answerReleasePolicy: answerPolicy, classId, passingScore10 }
  }
  async function save() {
    setError('')
    if (!title.trim() || selectedIds.length === 0 || (randomized && questionCount > selectedIds.length)) { setError('Nhập tiêu đề, chọn đủ câu hỏi nguồn và kiểm tra số câu cần bốc.'); return }
    setSaving(true)
    try {
      if (editing) await examApi.update(editing.id, payload())
      else await examApi.create(payload())
      await refresh(); setEditing(null); setTitle(''); setPin('')
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thể lưu kỳ thi') }
    finally { setSaving(false) }
  }
  async function changeStatus(exam: ExamView, action: 'publish' | 'close' | 'reopen' | 'draft') {
    setError('')
    try {
      if (action === 'publish') await examApi.publish(exam.id)
      else if (action === 'close') await examApi.close(exam.id)
      else if (action === 'reopen') await examApi.reopen(exam.id)
      else if (action === 'draft') await examApi.revertToDraft(exam.id)
      await refresh()
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Không thể cập nhật trạng thái') }
  }
  const visible = exams.filter((exam) => status === 'ALL' || exam.status === status)

  return <section className="teacher-module-page">
    <div className="content-top-bar"><div><h2>Quản lý kỳ thi</h2><p>Tạo đề từ ngân hàng câu hỏi, công bố, mở lại hoặc sửa đổi kỳ thi.</p></div>
      <button className="btn btn-teal" onClick={openCreate}>Tạo kỳ thi</button></div>
    {error && <div className="modal-alert" role="alert">{error}</div>}
    <div className="table-card" style={{ padding: 16, marginBottom: 20 }}>
      <label>Trạng thái <select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="ALL">Tất cả</option><option value="DRAFT">Bản nháp</option><option value="PUBLISHED">Đã công bố</option><option value="CLOSED">Đã đóng</option>
      </select></label>
      <div className="table-responsive"><table className="student-table"><thead><tr><th>Kỳ thi</th><th>Thời gian</th><th>Thời lượng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>{visible.map((exam) => <tr key={exam.id}><td><strong>{exam.title}</strong><br />{exam.questions.length} câu · PIN {exam.status === 'DRAFT' ? 'được cấu hình' : 'đã phát hành'}</td>
          <td>{new Date(exam.startTime).toLocaleString()}<br />đến {new Date(exam.endTime).toLocaleString()}</td><td>{exam.durationMinutes} phút</td>
          <td>
            <span style={{
              padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 600,
              background: exam.status === 'PUBLISHED' ? '#dcfce7' : exam.status === 'CLOSED' ? '#f1f5f9' : '#fef9c3',
              color: exam.status === 'PUBLISHED' ? '#166534' : exam.status === 'CLOSED' ? '#475569' : '#854d0e'
            }}>
              {exam.status === 'PUBLISHED' ? 'Đang mở thi' : exam.status === 'CLOSED' ? 'Đã đóng' : 'Bản nháp'}
            </span>
          </td>
          <td>
            {exam.status === 'DRAFT' && <>
              <button className="btn btn-teal btn-sm" onClick={() => void changeStatus(exam, 'publish')}>Công bố</button>{' '}
              <button className="btn btn-secondary btn-sm" onClick={() => openEdit(exam)}>Sửa</button>
            </>}
            {exam.status === 'PUBLISHED' && <>
              <button className="btn btn-secondary btn-sm" onClick={() => void changeStatus(exam, 'close')}>Đóng thi</button>{' '}
              <button className="btn btn-secondary btn-sm" title="Rút về bản nháp để sửa đổi" onClick={() => void changeStatus(exam, 'draft')}>Về nháp</button>
            </>}
            {exam.status === 'CLOSED' && <>
              <button className="btn btn-teal btn-sm" title="Mở lại kỳ thi nếu thời gian chưa hết" onClick={() => void changeStatus(exam, 'reopen')}>Mở lại thi</button>{' '}
              <button className="btn btn-secondary btn-sm" title="Chỉnh sửa hoặc gia hạn kỳ thi" onClick={() => openEdit(exam)}>Sửa kỳ thi</button>
            </>}
          </td></tr>)}
          {visible.length === 0 && <tr><td colSpan={5}>Chưa có kỳ thi phù hợp.</td></tr>}</tbody></table></div>
    </div>
    {(editing || title || pin) && <div className="table-card" style={{ padding: 20 }}>
      <h3>{editing ? `Sửa kỳ thi: ${editing.title} (${editing.status === 'CLOSED' ? 'Đã đóng' : editing.status === 'PUBLISHED' ? 'Đang mở' : 'Bản nháp'})` : 'Tạo kỳ thi'}</h3>
      <div className="modal-form">
        <label>Tiêu đề<input className="form-control" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Nhóm giảng viên<select className="form-control" value={groupId} onChange={(e) => { setGroupId(Number(e.target.value)); setSelectedIds([]) }}>{groups.map((g) => <option value={g.id} key={g.id}>{g.name}</option>)}</select></label>
        <label>Lớp dự thi<select className="form-control" value={classId ?? ''} onChange={(e)=>setClassId(e.target.value?Number(e.target.value):null)}><option value="">Tất cả sinh viên</option>{classes.map((c)=><option value={c.id} key={c.id}>{c.code} — {c.name}</option>)}</select></label>
        <label>Mô tả<textarea className="form-control" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <label>PIN<input className="form-control" value={pin} onChange={(e) => setPin(e.target.value)} /></label>
        <label>Thời lượng (phút)<input type="number" min={1} className="form-control" value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></label>
        <label>Bắt đầu<input type="datetime-local" className="form-control" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
        <label>Kết thúc nhận bài<input type="datetime-local" className="form-control" value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
        <fieldset><legend>Ngân hàng câu hỏi nguồn (mỗi câu 1 điểm)</legend>{questions.map((q) => <label key={q.id} style={{ display: 'block', margin: '8px 0' }}>
          <input type="checkbox" checked={selectedIds.includes(q.id)} onChange={(e) => setSelectedIds((ids) => e.target.checked ? [...ids, q.id] : ids.filter((id) => id !== q.id))} /> [{q.topic ?? 'Chung'} · {q.difficulty ?? 'MEDIUM'}] {q.content}
        </label>)}{questions.length === 0 && <p>Nhóm này chưa có câu hỏi khả dụng.</p>}</fieldset>
        <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={randomized} onChange={(e)=>setRandomized(e.target.checked)}/> Sinh nhiều mã đề ngẫu nhiên khi công bố</label>
        {randomized && <fieldset><legend>Cấu hình sinh mã đề</legend><p>Chủ đề lấy từ {selectedTopics.length ? selectedTopics.join(', ') : 'các câu hỏi đã chọn'}.</p>
          <label>Số câu mỗi mã đề<input type="number" min={1} max={selectedIds.length || 1} value={questionCount} onChange={(e)=>setQuestionCount(Number(e.target.value))}/></label>
          <label>Số mã đề<input type="number" min={1} max={50} value={variantCount} onChange={(e)=>setVariantCount(Number(e.target.value))}/></label>
          <div style={{display:'flex',gap:12}}>{(['easy','medium','hard'] as const).map((key)=><label key={key}>{key==='easy'?'Dễ':key==='medium'?'Trung bình':'Khó'} (%)<input type="number" min={0} max={100} value={matrix[key]} onChange={(e)=>setMatrix((m)=>({...m,[key]:Number(e.target.value)}))}/></label>)}</div>
          <small>Tỷ lệ phải cộng đúng 100%. Câu đã xuất hiện ở kỳ thi công bố trước được giảm trọng số bốc theo 1/(1 + số kỳ thi đã dùng).</small>
        </fieldset>}
        <fieldset><legend>Hiển thị đáp án sau khi nộp</legend><select className="form-control" value={answerPolicy} onChange={(e)=>setAnswerPolicy(e.target.value as typeof answerPolicy)}><option value="HIDDEN">Ẩn đáp án chi tiết</option><option value="AFTER_EXAM_END">Hiện khi kỳ thi kết thúc</option><option value="IMMEDIATELY_AFTER_SUBMISSION">Hiện ngay sau khi nộp</option></select></fieldset>
        <label>Điểm đạt (thang 10)<input type="number" min={0} max={10} step={0.25} value={passingScore10} onChange={(e)=>setPassingScore10(Number(e.target.value))}/></label>
      </div>
      <button className="btn btn-teal" disabled={saving} onClick={() => void save()}>{saving ? 'Đang lưu…' : (editing ? 'Cập nhật kỳ thi' : 'Tạo kỳ thi')}</button>
      <button className="btn btn-secondary" onClick={() => { setEditing(null); setTitle(''); setPin('') }}>Hủy</button>
    </div>}
  </section>
}

function toLocalInput(value: string) {
  const date = new Date(value); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16)
}
