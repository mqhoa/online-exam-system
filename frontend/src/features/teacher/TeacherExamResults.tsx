import { useEffect, useState } from 'react'
import { examApi, type ExamReport, type ExamView } from '../exam/examApi'

export function TeacherExamResults() {
  const [exams, setExams] = useState<ExamView[]>([])
  const [examId, setExamId] = useState<number | null>(null)
  const [report, setReport] = useState<ExamReport | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { examApi.list().then((items) => { setExams(items); if (items[0]) setExamId(items[0].id) })
    .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được kỳ thi')) }, [])
  useEffect(() => { if (examId === null) return; examApi.report(examId).then(setReport)
    .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không tải được báo cáo')) }, [examId])
  const selected = exams.find((exam) => exam.id === examId)
  function exportCsv() {
    const results = report?.results ?? []
    const rows = [['Mã sinh viên', 'Họ tên', 'Trạng thái', 'Điểm thang 10', 'Điểm thô', 'Tổng điểm', 'Đạt', 'Thời gian nộp'],
      ...results.map((r) => [r.studentUsername, r.studentName, r.status, String(r.scoreOutOf10), String(r.score), String(r.totalScore), r.passed ? 'Đạt' : 'Trượt', r.submittedAt ?? ''])]
    const csv = rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n')
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
    link.download = `results-${selected?.id ?? 'exam'}.csv`; link.click(); URL.revokeObjectURL(link.href)
  }
  const max = Math.max(1, ...(report?.scoreDistribution.map((b) => b.count) ?? []))
  return <section className="teacher-module-page">
    <div className="content-top-bar"><div><h2>Kết quả kỳ thi</h2><p>Phổ điểm chuẩn hóa 0–10, kết quả đạt/trượt và bảng điểm chi tiết.</p></div>
      <button className="btn btn-teal" disabled={!report?.results.length} onClick={exportCsv}>Xuất CSV</button></div>
    {error && <div className="modal-alert" role="alert">{error}</div>}
    <div className="table-card" style={{ padding: 16 }}><label>Kỳ thi <select className="form-control" value={examId ?? ''} onChange={(e) => setExamId(Number(e.target.value))}>
      {exams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}</select></label>
      {report && <>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:12,margin:'16px 0'}}>
          <Metric label="Sĩ số lớp" value={report.enrolledCount}/><Metric label="Đã nộp" value={report.submittedCount}/><Metric label="Chưa nộp" value={report.notSubmittedCount}/><Metric label="Đạt" value={report.passedCount}/><Metric label="Trượt" value={report.failedCount}/>
          <Metric label="Tỷ lệ đạt" value={`${report.passRatePercent.toFixed(1)}%`}/><Metric label="Điểm TB / 10" value={report.averageScore10.toFixed(2)}/>
        </div>
        <div aria-label="Phổ điểm từ 0 đến 10" style={{display:'flex',alignItems:'end',gap:5,height:180,padding:'12px 4px 4px',borderBottom:'1px solid #cbd5e1'}}>
          {report.scoreDistribution.map((bucket) => <div key={bucket.label} title={`${bucket.label}: ${bucket.count} sinh viên`} style={{flex:1,textAlign:'center',height:'100%',display:'flex',flexDirection:'column',justifyContent:'end',gap:4}}>
            <span style={{fontSize:12}}>{bucket.count || ''}</span><div style={{height:`${bucket.count/max*125}px`,minHeight:bucket.count?3:0,background:'#0d9488',borderRadius:'4px 4px 0 0'}}/><small style={{fontSize:10}}>{bucket.label}</small>
          </div>)}
        </div>
        <p style={{fontSize:12,color:'#64748b'}}>Tỷ lệ đạt tính trên số bài đã nộp; sĩ số lớp và số chưa nộp được hiển thị riêng.</p>
        <div className="table-responsive"><table className="student-table"><thead><tr><th>Sinh viên</th><th>Trạng thái</th><th>Điểm / 10</th><th>Điểm thô</th><th>Kết quả</th><th>Thời gian nộp</th></tr></thead>
          <tbody>{report.results.map((r) => <tr key={r.attemptId}><td>{r.studentName} ({r.studentUsername})</td><td>{r.status}</td>
            <td>{r.scoreOutOf10.toFixed(2)} / 10</td><td>{r.score} / {r.totalScore}</td><td>{r.passed ? 'Đạt' : 'Trượt'}</td><td>{r.submittedAt ? new Date(r.submittedAt).toLocaleString() : '—'}</td></tr>)}
            {!report.results.length && <tr><td colSpan={6}>Chưa có bài nộp.</td></tr>}</tbody></table></div>
      </>}
    </div>
  </section>
}

function Metric({label,value}:{label:string;value:string|number}) { return <div style={{background:'#f8fafc',border:'1px solid #e2e8f0',borderRadius:8,padding:12}}><small style={{color:'#64748b'}}>{label}</small><div style={{fontSize:22,fontWeight:700}}>{value}</div></div> }
