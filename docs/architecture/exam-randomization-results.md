# Sinh mã đề, công bố đáp án và báo cáo kỳ thi

Cập nhật: 01/12/2026. Tài liệu này mô tả phần triển khai trong migration V9 và mã nguồn hiện tại.

## 1. Ngân hàng câu hỏi

Mỗi câu có `topic` và `difficulty` (`EASY`, `MEDIUM`, `HARD`). Khi thêm/sửa câu, giáo viên nhập chủ đề và độ khó; câu nhập bằng Excel dùng thêm hai cột `Chủ đề` và `Độ khó`. Giá trị mặc định cho dữ liệu cũ là `Chung` và `MEDIUM`.

## 2. Sinh mã đề

Giáo viên chọn nhóm, các câu nguồn, số câu mỗi mã đề, số mã đề (1–50), các chủ đề trong tập câu đã chọn và tỷ lệ độ khó. Tổng tỷ lệ phải bằng 100%. Khi công bố, backend phân bổ số câu cho từng mức theo phương pháp phần dư lớn nhất để tổng số luôn bằng số câu yêu cầu. Nếu ngân hàng không đủ số câu ở bất kỳ mức nào, giao dịch công bố bị từ chối và kỳ thi vẫn ở trạng thái nháp.

Trong từng mức độ khó, backend bốc không hoàn lại trong một mã đề bằng weighted sampling. Trọng số câu hỏi là `1 / (1 + số kỳ thi đã công bố có sử dụng câu đó)`. Do đó câu chưa từng công bố có trọng số cao nhất; câu được dùng nhiều hơn vẫn có thể xuất hiện nếu cần đủ số lượng. Khi tạo nhiều mã, bộ sinh tiếp tục giảm trọng số câu đã được dùng trong các mã vừa tạo để khuyến khích đa dạng. Mỗi mã có code ổn định (A, B, C, …), thứ tự câu được xáo và lựa chọn câu được lưu trong database.

Các bảng `exam_questions` giữ pool câu nguồn và điểm; `exam_variants` lưu mã đề; `exam_variant_questions` lưu câu, thứ tự và điểm theo mã. Lượt thi trỏ tới một mã đề qua `exam_attempts.variant_id`. Mã được phân đều theo lượt làm ít nhất, ngẫu nhiên khi hòa. Tải lại trang tiếp tục dùng đúng mã đã gán. Với kỳ thi cố định cũ, migration V9 tạo một mã A có cùng danh sách/thứ tự câu ban đầu.

## 3. Quyền truy cập và đáp án sau khi nộp

Kỳ thi có thể gắn với một lớp. Danh sách kỳ thi của sinh viên và API bắt đầu thi chỉ cho phép thành viên lớp được gán. Để mở cho mọi sinh viên, để trống lớp. Thay đổi cấu hình sau khi đã có lượt làm bị từ chối để giữ nguyên đề và dữ liệu chấm.

Chính sách `answerReleasePolicy`:

| Giá trị | Hành vi |
|---|---|
| `HIDDEN` | Không trả đáp án đúng hoặc nội dung rà soát cho sinh viên. Đây là mặc định. |
| `AFTER_EXAM_END` | Chỉ trả phần rà soát sau khi sinh viên nộp và `end_time` của kỳ thi đã qua. |
| `IMMEDIATELY_AFTER_SUBMISSION` | Trả phần rà soát ngay khi attempt được nộp. |

API kết quả của sinh viên chỉ thêm `answerDetails` khi chính sách cho phép. API tải attempt đã nộp không trả câu hỏi hoặc đáp án đã lưu; API đề thi thông thường cũng không trả đáp án đúng. Giáo viên/admin có thể đổi chính sách khi cập nhật đề trước khi có lượt làm.

## 4. Chấm và báo cáo

Điểm thô được tính theo mã đề đã gán. API báo cáo chuẩn hóa điểm thành thang 10: `điểm thang 10 = điểm đạt / tổng điểm của mã đề × 10`. Ngưỡng đạt cấu hình theo đề, mặc định 5/10. Phổ điểm có 10 khoảng: `[0,1)`, `[1,2)`, …, `[8,9)`, `[9,10]`; điểm 10 thuộc khoảng cuối. Báo cáo trả bảng sinh viên, điểm thô, điểm chuẩn hóa, trạng thái đạt/trượt, số đã nộp, sĩ số lớp và số chưa nộp.

Tỷ lệ đạt được tính trên số attempt đã nộp (SUBMITTED hoặc AUTO_SUBMITTED); sinh viên chưa nộp được hiển thị riêng và không bị tính là trượt. Nếu không gắn lớp, hệ thống không có sĩ số để xác định người chưa dự thi, do đó chỉ báo cáo các attempt đã nộp.

## 5. API và mã nguồn chính

- `POST/PUT /api/exams`: lưu `randomizationConfig`, `answerReleasePolicy`, `classId`, `passingScore10` và pool câu hỏi.
- `POST /api/exams/{id}/publish`: kiểm tra ma trận và sinh các mã đề.
- `GET /api/exams/{id}/report`: phổ điểm, thống kê và bảng điểm; yêu cầu giáo viên thuộc nhóm hoặc admin.
- `GET /api/classes/available-for-exams`: danh sách lớp đang hoạt động cho form kỳ thi.
- `GET /api/attempts/{id}/result`: điểm và phần rà soát theo chính sách.
- Cài đặt sinh/chấm/báo cáo: `backend/src/main/java/com/mqhoa/onlineexam/exam/ExamService.java`.
- DTO/API: `backend/src/main/java/com/mqhoa/onlineexam/exam/dto/ExamDtos.java`, `ExamController.java`.
- Chủ đề/độ khó câu hỏi: package `backend/src/main/java/com/mqhoa/onlineexam/question/`.
- Giao diện: `frontend/src/features/teacher/TeacherExamManagement.tsx`, `TeacherExamResults.tsx`, `TeacherQuestionBank.tsx`, `frontend/src/features/student/StudentExamResult.tsx`.
- Schema chuyển đổi: `backend/src/main/resources/db/migration/V9__randomized_exams_reporting_and_answer_policy.sql`.

## 6. Phạm vi và lưu ý

Thuật toán điều chỉnh xác suất theo số kỳ thi đã công bố, không phải bảo đảm tuyệt đối một câu sẽ không lặp lại. Nếu tập nguồn nhỏ, các mã có thể trùng tập câu; hệ thống vẫn xáo thứ tự và lưu code riêng. Số câu của mỗi mức phải có đủ trong nhóm chủ đề đã chọn. Báo cáo chưa tính sinh viên vắng thi thành trượt; nó tách riêng bài chưa nộp để người quản lý áp dụng quy chế đào tạo phù hợp.
