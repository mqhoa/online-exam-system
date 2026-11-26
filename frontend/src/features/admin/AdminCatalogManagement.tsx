import { useEffect, useState } from 'react'
import { adminApi, type ManagedUser, type SubjectRow, type TeacherGroupRow } from './adminApi'

type Props = { viewId: 'classes' | 'subjects' }

export function AdminCatalogManagement({ viewId }: Props) {
  const isSubjects = viewId === 'subjects'
  const [subjects, setSubjects] = useState<SubjectRow[]>([])
  const [groups, setGroups] = useState<TeacherGroupRow[]>([])
  const [teachers, setTeachers] = useState<ManagedUser[]>([])

  const [subjectId, setSubjectId] = useState(0)
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null)
  const [groupId, setGroupId] = useState<number | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<number[]>([])
  const [quickTeacherInput, setQuickTeacherInput] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)

  async function refresh() {
    const [s, g, u] = await Promise.all([adminApi.subjects(), adminApi.groups(), adminApi.users()])
    setSubjects(s)
    setGroups(g)
    setTeachers(u.filter((x) => x.role === 'TEACHER' && x.enabled))
    if (!subjectId && s[0]) setSubjectId(s[0].id)
  }

  useEffect(() => {
    void refresh()
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được danh mục'))
      .finally(() => setLoading(false))
  }, [])

  function clear() {
    setGroupId(null)
    setEditingSubjectId(null)
    setCode('')
    setName('')
    setDescription('')
    setSelectedTeacherIds([])
    setQuickTeacherInput('')
  }

  async function editGroup(group: TeacherGroupRow) {
    setGroupId(group.id)
    setName(group.name)
    const subject = subjects.find((s) => s.code === group.subjectCode)
    setSubjectId(subject?.id ?? 0)
    try {
      const ids = await adminApi.groupTeachers(group.id)
      setSelectedTeacherIds(ids)
      setQuickTeacherInput('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được phân công giảng viên')
    }
  }

  async function saveSubject() {
    setError('')
    setMessage('')
    try {
      await adminApi.saveSubject({ id: editingSubjectId ?? undefined, code, name, description })
      clear()
      await refresh()
      setMessage('Đã lưu môn học.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu môn học')
    }
  }

  async function saveGroup() {
    setError('')
    setMessage('')
    try {
      const group = await adminApi.saveGroup({ id: groupId ?? undefined, subjectId, name, description })
      
      // Resolve any pending quick teacher input
      const extraIds: number[] = []
      if (quickTeacherInput.trim()) {
        const parts = quickTeacherInput.split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean)
        for (const part of parts) {
          const num = Number(part)
          if (Number.isInteger(num) && num > 0) {
            extraIds.push(num)
          } else {
            const matched = teachers.find(
              (t) =>
                t.email?.toLowerCase() === part.toLowerCase() ||
                t.username.toLowerCase() === part.toLowerCase()
            )
            if (matched) extraIds.push(matched.id)
          }
        }
      }

      const finalIds = [...new Set([...selectedTeacherIds, ...extraIds])]
      await adminApi.setGroupTeachers(group.id, finalIds)
      clear()
      await refresh()
      setMessage('Đã lưu nhóm và phân công giảng viên thành công.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu nhóm giảng viên')
    }
  }

  async function toggleGroup(group: TeacherGroupRow) {
    const enabled = !group.enabled
    if (!window.confirm(`${enabled ? 'Mở lại' : 'Vô hiệu hóa'} nhóm “${group.name}”?`)) return
    try {
      await adminApi.setGroupEnabled(group.id, enabled)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể cập nhật trạng thái nhóm')
    }
  }

  function handleAddQuickTeacher() {
    const val = quickTeacherInput.trim()
    if (!val) return
    const matched = teachers.find(
      (t) =>
        t.email?.toLowerCase() === val.toLowerCase() ||
        t.username.toLowerCase() === val.toLowerCase() ||
        String(t.id) === val
    )
    if (matched) {
      if (!selectedTeacherIds.includes(matched.id)) {
        setSelectedTeacherIds((prev) => [...prev, matched.id])
      }
      setQuickTeacherInput('')
    } else {
      alert(`Không tìm thấy giảng viên với email hoặc tên đăng nhập "${val}".`)
    }
  }

  return (
    <section className="student-management-page">
      <div className="content-top-bar">
        <div>
          <h2>{isSubjects ? 'Quản lý môn học' : 'Quản lý nhóm giảng viên'}</h2>
          <p>
            {isSubjects
              ? 'Danh mục môn học lưu trong PostgreSQL.'
              : 'Tạo nhóm theo môn học và phân công tài khoản giảng viên (hỗ trợ chọn theo tên hoặc email).'}
          </p>
        </div>
      </div>

      {error && <div className="modal-alert" role="alert">{error}</div>}
      {message && <div className="import-hint-box" role="status">{message}</div>}

      <div className="table-card" style={{ padding: 20, marginBottom: 18 }}>
        <h3>{isSubjects ? (editingSubjectId ? 'Sửa môn học' : 'Thêm môn học') : (groupId ? 'Sửa nhóm & phân công' : 'Tạo nhóm giảng viên')}</h3>
        <div className="modal-form" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          {isSubjects ? (
            <label>
              Mã môn
              <input className="form-control" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VD: CS101" />
            </label>
          ) : (
            <label>
              Môn học
              <select className="form-control" value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))}>
                <option value={0}>Chọn môn học</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {isSubjects ? (
            <label>
              Tên môn
              <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Lập trình Java" />
            </label>
          ) : (
            <label>
              Tên nhóm giảng viên
              <input className="form-control" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Nhóm Java Cơ bản" />
            </label>
          )}

          <label>
            Mô tả
            <input className="form-control" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Mô tả nhóm / môn..." />
          </label>

          {/* Teacher assignment widget */}
          {!isSubjects && (
            <div style={{ gridColumn: '1 / -1', background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <label style={{ fontWeight: 600, display: 'block', marginBottom: 8, color: '#1e293b' }}>
                Giảng viên được phân công vào nhóm ({selectedTeacherIds.length} đã chọn):
              </label>

              {/* Selected teacher badges / pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12, minHeight: 32, alignItems: 'center' }}>
                {selectedTeacherIds.length === 0 ? (
                  <span style={{ color: '#64748b', fontStyle: 'italic', fontSize: 13 }}>
                    Chưa có giảng viên nào được chọn. Hãy chọn từ danh sách bên dưới.
                  </span>
                ) : (
                  selectedTeacherIds.map((id) => {
                    const t = teachers.find((x) => x.id === id)
                    return (
                      <span
                        key={id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          background: '#e0f2fe',
                          color: '#0369a1',
                          padding: '4px 10px',
                          borderRadius: 16,
                          fontSize: 13,
                          fontWeight: 500,
                          border: '1px solid #bae6fd',
                        }}
                      >
                        <span>{t?.fullName || `Giảng viên #${id}`}</span>
                        <span style={{ fontSize: 11, opacity: 0.85 }}>({t?.email || t?.username || `ID: ${id}`})</span>
                        <button
                          type="button"
                          onClick={() => setSelectedTeacherIds((prev) => prev.filter((x) => x !== id))}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            fontWeight: 'bold',
                            color: '#0369a1',
                            fontSize: 15,
                            lineHeight: 1,
                            padding: '0 2px',
                          }}
                          title="Xóa giảng viên khỏi nhóm"
                        >
                          ×
                        </button>
                      </span>
                    )
                  })
                )}
              </div>

              {/* Selection inputs */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(250px, 1.5fr) minmax(200px, 1fr) auto', gap: 8, alignItems: 'center' }}>
                <select
                  className="form-control"
                  value=""
                  onChange={(e) => {
                    const id = Number(e.target.value)
                    if (id && !selectedTeacherIds.includes(id)) {
                      setSelectedTeacherIds((prev) => [...prev, id])
                    }
                  }}
                >
                  <option value="">-- Chọn giảng viên từ danh sách (Họ tên · Email) --</option>
                  {teachers
                    .filter((t) => !selectedTeacherIds.includes(t.id))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} · {t.email || t.username} (ID: {t.id})
                      </option>
                    ))}
                </select>

                <input
                  className="form-control"
                  placeholder="Hoặc gõ email/username..."
                  value={quickTeacherInput}
                  onChange={(e) => setQuickTeacherInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleAddQuickTeacher()
                    }
                  }}
                />

                <button type="button" className="btn btn-secondary" onClick={handleAddQuickTeacher} style={{ whiteSpace: 'nowrap' }}>
                  Thêm
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-teal"
              disabled={isSubjects ? !code || !name : !name || !subjectId}
              onClick={() => void (isSubjects ? saveSubject() : saveGroup())}
            >
              Lưu
            </button>
            <button type="button" className="btn btn-secondary" onClick={clear}>
              Làm mới
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <p>Đang tải danh mục…</p>
      ) : isSubjects ? (
        <div className="table-card">
          <div className="table-responsive">
            <table className="student-table">
              <thead>
                <tr>
                  <th>Mã môn</th>
                  <th>Tên môn học</th>
                  <th>Mô tả</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((subject) => (
                  <tr key={subject.id}>
                    <td>{subject.code}</td>
                    <td>{subject.name}</td>
                    <td>{subject.description ?? '—'}</td>
                    <td>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingSubjectId(subject.id)
                          setCode(subject.code)
                          setName(subject.name)
                          setDescription(subject.description ?? '')
                        }}
                      >
                        Sửa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="table-card">
          <div className="table-responsive">
            <table className="student-table">
              <thead>
                <tr>
                  <th>Môn</th>
                  <th>Nhóm</th>
                  <th>Giảng viên</th>
                  <th>Câu hỏi</th>
                  <th>Kỳ thi</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <tr key={group.id}>
                    <td>
                      {group.subjectCode} · {group.subjectName}
                    </td>
                    <td>{group.name}</td>
                    <td>{group.memberCount} thành viên</td>
                    <td>{group.questionCount}</td>
                    <td>{group.examCount}</td>
                    <td>{group.enabled ? 'Đang hoạt động' : 'Đã ẩn'}</td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => void editGroup(group)}>
                        Sửa / phân công
                      </button>{' '}
                      <button className="btn btn-secondary btn-sm" onClick={() => void toggleGroup(group)}>
                        {group.enabled ? 'Vô hiệu hóa' : 'Mở lại'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
