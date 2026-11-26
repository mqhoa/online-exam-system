import { useEffect, useState } from 'react'
import { examApi, type TeacherGroup } from '../exam/examApi'
import { aiApi, type AiJob } from './aiApi'

export function TeacherAiGeneration() {
  const [groups, setGroups] = useState<TeacherGroup[]>([])
  const [groupId, setGroupId] = useState(0)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [questionCount, setQuestionCount] = useState(5)
  const [difficulty, setDifficulty] = useState('MEDIUM')
  const [focusTopic, setFocusTopic] = useState('')
  const [job, setJob] = useState<AiJob | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [savedIndexes, setSavedIndexes] = useState<number[]>([])
  const [dismissedIndexes, setDismissedIndexes] = useState<number[]>([])
  const [savingIndex, setSavingIndex] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    void examApi.groups().then((items) => {
      setGroups(items)
      if (items[0]) setGroupId(items[0].id)
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được nhóm giảng viên'))
  }, [])

  useEffect(() => {
    if (!job || !['PENDING', 'PROCESSING'].includes(job.status)) return
    const timer = window.setTimeout(() => {
      void aiApi.get(job.id).then((current) => {
        setJob(current)
        if (current.status === 'COMPLETED') {
          // Mặc định chọn tất cả các câu hỏi
          setSelected(current.questions.map((_, index) => index))
        }
      }).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không thể kiểm tra tiến trình AI'))
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [job])

  async function startGeneration() {
    setError('')
    setMessage('')
    if (!selectedFile || !groupId || !focusTopic.trim()) {
      setError('Chọn nhóm, tệp PDF và nhập chủ đề trước khi tạo câu hỏi.')
      return
    }
    setBusy(true)
    setSavedIndexes([])
    setDismissedIndexes([])
    try {
      const created = await aiApi.create({
        file: selectedFile,
        teacherGroupId: groupId,
        focusTopic: focusTopic.trim(),
        questionCount,
        difficulty,
      })
      setJob(created)
      setSelected([])
      setMessage('Tài liệu đã được gửi để phân tích. Đang trích xuất nội dung...')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể bắt đầu sinh câu hỏi')
    } finally {
      setBusy(false)
    }
  }

  // Duyệt một câu hỏi cụ thể (không đóng job, không ảnh hưởng các câu khác)
  async function approveSingle(index: number) {
    if (!job || savedIndexes.includes(index)) return
    setSavingIndex(index)
    setError('')
    try {
      await aiApi.approve(job.id, [index])
      setSavedIndexes((prev) => [...prev, index])
      setSelected((prev) => prev.filter((i) => i !== index))
      setMessage(`Đã lưu câu hỏi số ${index + 1} vào ngân hàng câu hỏi thành công.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu câu hỏi')
    } finally {
      setSavingIndex(null)
    }
  }

  // Duyệt nhiều câu hỏi được chọn
  async function approveSelected() {
    const toApprove = selected.filter((i) => !savedIndexes.includes(i) && !dismissedIndexes.includes(i))
    if (!job || toApprove.length === 0) return
    setBusy(true)
    setError('')
    try {
      const result = await aiApi.approve(job.id, toApprove)
      setSavedIndexes((prev) => [...new Set([...prev, ...toApprove])])
      setSelected([])
      setMessage(`Đã lưu thành công ${result.savedCount} câu hỏi đã chọn vào ngân hàng câu hỏi.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu câu hỏi')
    } finally {
      setBusy(false)
    }
  }

  // Duyệt tất cả các câu chưa lưu
  async function approveAllRemaining() {
    if (!job) return
    const remaining = job.questions
      .map((_, i) => i)
      .filter((i) => !savedIndexes.includes(i) && !dismissedIndexes.includes(i))
    if (remaining.length === 0) return
    setBusy(true)
    setError('')
    try {
      const result = await aiApi.approve(job.id, remaining)
      setSavedIndexes((prev) => [...new Set([...prev, ...remaining])])
      setSelected([])
      setMessage(`Đã duyệt và lưu tất cả ${result.savedCount} câu hỏi vào ngân hàng câu hỏi.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu câu hỏi')
    } finally {
      setBusy(false)
    }
  }

  function dismissQuestion(index: number) {
    setDismissedIndexes((prev) => [...prev, index])
    setSelected((prev) => prev.filter((i) => i !== index))
  }

  function toggle(index: number) {
    setSelected((items) => items.includes(index) ? items.filter((i) => i !== index) : [...items, index])
  }

  function toggleAll() {
    if (!job) return
    const activeIndexes = job.questions
      .map((_, i) => i)
      .filter((i) => !savedIndexes.includes(i) && !dismissedIndexes.includes(i))
    if (selected.length === activeIndexes.length) {
      setSelected([])
    } else {
      setSelected(activeIndexes)
    }
  }

  function finishJob() {
    setJob(null)
    setSelected([])
    setSavedIndexes([])
    setDismissedIndexes([])
    setMessage('Đã hoàn tất phiên duyệt câu hỏi AI.')
  }

  const statusText = job?.status === 'PENDING'
    ? 'Đang chờ xử lý…'
    : job?.status === 'PROCESSING'
    ? 'Đang trích xuất PDF và gọi Gemini AI…'
    : job?.status === 'COMPLETED'
    ? 'Hoàn tất! Bạn có thể duyệt từng câu hoặc duyệt hàng loạt bên dưới.'
    : ''

  const activeQuestionsCount = job?.questions
    ? job.questions.filter((_, i) => !dismissedIndexes.includes(i)).length
    : 0

  const remainingToSaveCount = job?.questions
    ? job.questions.filter((_, i) => !savedIndexes.includes(i) && !dismissedIndexes.includes(i)).length
    : 0

  return (
    <div className="teacher-module-page">
      <div className="content-top-bar">
        <div>
          <h2>Sinh câu hỏi từ PDF bằng AI</h2>
          <p>Gemini phân tích nội dung PDF dạng văn bản. Giảng viên có thể duyệt từng câu riêng lẻ hoặc duyệt tất cả để lưu vào ngân hàng.</p>
        </div>
      </div>

      {error && <div className="modal-alert" role="alert">{error}</div>}
      {message && <div className="import-hint-box" role="status">{message}</div>}

      <div className="table-card" style={{ padding: 20 }}>
        <div className="modal-form">
          <label>
            Nhóm giảng viên
            <select className="form-control" value={groupId} onChange={(e) => setGroupId(Number(e.target.value))}>
              <option value={0}>Chọn nhóm</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.subjectCode} · {g.name}</option>
              ))}
            </select>
          </label>
          <label>
            Tệp PDF
            <input className="form-control" type="file" accept="application/pdf,.pdf" onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)} />
          </label>
          <label>
            Chủ đề trọng tâm
            <input className="form-control" maxLength={300} value={focusTopic} onChange={(e) => setFocusTopic(e.target.value)} placeholder="Ví dụ: Lập trình hướng đối tượng trong Java" />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label>
              Số câu hỏi
              <select className="form-control" value={questionCount} onChange={(e) => setQuestionCount(Number(e.target.value))}>
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={15}>15</option>
                <option value={20}>20</option>
              </select>
            </label>
            <label>
              Độ khó
              <select className="form-control" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                <option value="EASY">Dễ</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HARD">Khó</option>
              </select>
            </label>
          </div>
          <button type="button" className="btn btn-teal" disabled={busy || !groups.length} onClick={() => void startGeneration()}>
            {busy ? 'Đang xử lý…' : 'Phân tích PDF và sinh câu hỏi'}
          </button>
        </div>
      </div>

      {job && (
        <div className="table-card" style={{ padding: 20, marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>Tiến trình #{job.id}</h3>
              <p style={{ margin: '4px 0 0', color: '#64748b' }}>{statusText}</p>
            </div>
            {job.status === 'COMPLETED' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={toggleAll}
                  disabled={busy || remainingToSaveCount === 0}
                >
                  {selected.length === remainingToSaveCount && remainingToSaveCount > 0 ? 'Bỏ chọn tất cả' : 'Chọn tất cả chưa lưu'}
                </button>
                <button
                  type="button"
                  className="btn btn-teal btn-sm"
                  disabled={busy || selected.length === 0}
                  onClick={() => void approveSelected()}
                >
                  Duyệt các câu đã chọn ({selected.length})
                </button>
                <button
                  type="button"
                  className="btn btn-green btn-sm"
                  disabled={busy || remainingToSaveCount === 0}
                  onClick={() => void approveAllRemaining()}
                >
                  Duyệt tất cả còn lại ({remainingToSaveCount})
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={finishJob}
                >
                  Hoàn tất phiên
                </button>
              </div>
            )}
          </div>

          {job.status === 'FAILED' && (
            <div className="modal-alert" role="alert">
              {job.errorMessage ?? 'AI không xử lý được tài liệu.'}
            </div>
          )}

          {job.status === 'COMPLETED' && (
            <>
              <div style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13, border: '1px solid #e2e8f0', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <span>Tổng cộng: <strong>{job.questions.length}</strong> câu hỏi</span>
                <span style={{ color: '#166534' }}>✓ Đã lưu: <strong>{savedIndexes.length}</strong></span>
                <span style={{ color: '#0369a1' }}>Chưa duyệt: <strong>{remainingToSaveCount}</strong></span>
                {dismissedIndexes.length > 0 && <span style={{ color: '#94a3b8' }}>Đã bỏ qua: <strong>{dismissedIndexes.length}</strong></span>}
              </div>

              {job.questions.map((question, index) => {
                if (dismissedIndexes.includes(index)) return null
                const isSaved = savedIndexes.includes(index)
                const isSingleSaving = savingIndex === index

                return (
                  <article
                    key={index}
                    style={{
                      padding: 16,
                      marginBottom: 14,
                      border: isSaved ? '1px solid #86efac' : '1px solid #dbe4ea',
                      borderRadius: 8,
                      background: isSaved ? '#f0fdf4' : '#ffffff',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 8 }}>
                      <label style={{ display: 'flex', gap: 10, fontWeight: 700, fontSize: 15, cursor: isSaved ? 'default' : 'pointer' }}>
                        {!isSaved && (
                          <input
                            type="checkbox"
                            checked={selected.includes(index)}
                            onChange={() => toggle(index)}
                            style={{ marginTop: 4 }}
                          />
                        )}
                        <span>{index + 1}. {question.content}</span>
                      </label>

                      {/* Nút hành động cho từng câu hỏi */}
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                        {isSaved ? (
                          <span style={{ background: '#dcfce7', color: '#166534', padding: '4px 10px', borderRadius: 16, fontSize: 12, fontWeight: 700, border: '1px solid #bbf7d0' }}>
                            ✓ Đã lưu vào ngân hàng
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn btn-teal btn-sm"
                              disabled={busy || isSingleSaving}
                              onClick={() => void approveSingle(index)}
                              title="Duyệt và lưu duy nhất câu hỏi này vào ngân hàng"
                            >
                              {isSingleSaving ? 'Đang lưu…' : 'Lưu câu này'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busy || isSingleSaving}
                              onClick={() => dismissQuestion(index)}
                              title="Bỏ qua câu hỏi này không lưu"
                            >
                              Bỏ qua
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <p style={{ fontSize: 12, color: '#64748b', margin: '4px 0 8px 24px' }}>
                      <span style={{ fontWeight: 600, color: '#334155' }}>{question.questionType}</span> · <em>{question.explanation}</em>
                    </p>

                    <ul style={{ margin: '8px 0 0 24px', paddingLeft: 18 }}>
                      {question.options.map((option, oi) => (
                        <li key={oi} style={{ fontWeight: option.correct ? 700 : 400, color: option.correct ? '#166534' : '#1e293b', marginBottom: 3 }}>
                          {option.content} {option.correct ? '✓ (Đáp án đúng)' : ''}
                        </li>
                      ))}
                    </ul>
                  </article>
                )
              })}

              {activeQuestionsCount === 0 && (
                <p style={{ fontStyle: 'italic', color: '#64748b' }}>Tất cả câu hỏi đã được lưu hoặc bỏ qua.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
