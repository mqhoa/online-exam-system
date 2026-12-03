package com.mqhoa.onlineexam.exam;

import static com.mqhoa.onlineexam.exam.dto.ExamDtos.*;
import com.mqhoa.onlineexam.common.ForbiddenOperationException;
import com.mqhoa.onlineexam.common.InvalidRequestException;
import com.mqhoa.onlineexam.common.ResourceNotFoundException;
import com.mqhoa.onlineexam.question.QuestionType;
import com.mqhoa.onlineexam.exam.repository.ExamRepository;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExamService {
    private final JdbcTemplate jdbc;
    private final ExamRepository repository;
    private final ObjectMapper objectMapper;
    public ExamService(JdbcTemplate jdbc, ExamRepository repository, ObjectMapper objectMapper) { this.jdbc = jdbc; this.repository = repository; this.objectMapper = objectMapper; }

    private record Actor(long id, String role) {}
    private static final String SHORT_ANSWER_MATCH = "EXISTS (SELECT 1 FROM options o WHERE o.question_id=q.id AND o.is_correct=TRUE AND (" +
            "regexp_replace(lower(btrim(COALESCE(ea.answer_text,''))), '[[:space:]]+', ' ', 'g') = regexp_replace(lower(btrim(o.content)), '[[:space:]]+', ' ', 'g') " +
            "OR (CASE WHEN regexp_replace(lower(btrim(COALESCE(ea.answer_text,''))), '[[:space:]]+', ' ', 'g') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$' " +
            "AND regexp_replace(lower(btrim(o.content)), '[[:space:]]+', ' ', 'g') ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$' " +
            "THEN regexp_replace(lower(btrim(COALESCE(ea.answer_text,''))), '[[:space:]]+', ' ', 'g')::numeric = regexp_replace(lower(btrim(o.content)), '[[:space:]]+', ' ', 'g')::numeric ELSE FALSE END)))";
    private Actor actor(Authentication auth) {
        var actor = repository.findEnabledActor(auth.getName());
        return new Actor(actor.id(), actor.role());
    }
    private void requireRole(Actor a, String... roles) {
        if (Arrays.stream(roles).noneMatch(a.role()::equals)) throw new ForbiddenOperationException("Your role cannot perform this operation");
    }
    private boolean member(long teacherId, long groupId) {
        return repository.isTeacherGroupMember(teacherId, groupId);
    }

    @Transactional
    public ExamView create(ExamRequest r, Authentication auth) {
        Actor a=actor(auth); requireRole(a,"TEACHER","ADMIN");
        if (r.endTime().isBefore(r.startTime()) || !r.endTime().isAfter(r.startTime())) throw new InvalidRequestException("Exam end time must be after start time");
        if ("TEACHER".equals(a.role()) && !member(a.id(),r.teacherGroupId())) throw new ForbiddenOperationException("Teacher is not assigned to this group");
        validateQuestions(r.teacherGroupId(),r.questions());
        validateExamSettings(r);
        validateClass(r.classId());
        long id=jdbc.queryForObject("INSERT INTO exams(group_id,title,description,created_by,start_time,end_time,duration_minutes,pin,status,randomization_config,answer_release_policy,class_id,passing_score_10) VALUES (?,?,?,?,?,?,?,?,'DRAFT',CAST(? AS JSONB),?,?,?) RETURNING id",Long.class,r.teacherGroupId(),r.title().trim(),r.description(),a.id(),Timestamp.from(r.startTime()),Timestamp.from(r.endTime()),r.durationMinutes(),r.pin(),json(r.randomizationConfig()),policy(r.answerReleasePolicy()),r.classId(),r.passingScore10()==null?BigDecimal.valueOf(5):r.passingScore10());
        int order=1; for(QuestionPick q:r.questions()) jdbc.update("INSERT INTO exam_questions(exam_id,question_id,question_order,score) VALUES (?,?,?,?)",id,q.questionId(),order++,q.score());
        return getExam(id,a,false,true);
    }
    @Transactional
    public ExamView update(long id, ExamRequest r, Authentication auth) {
        Actor a=actor(auth); requireRole(a,"TEACHER","ADMIN"); ExamRow old=examRow(id);
        requireExamEditor(a,old);
        if(!"DRAFT".equals(old.status())) {
            Integer attempts = jdbc.queryForObject("SELECT count(*) FROM exam_attempts WHERE exam_id=?", Integer.class, id);
            if(attempts != null && attempts > 0) {
                throw new InvalidRequestException("Không thể thay đổi cấu hình kỳ thi sau khi đã có lượt làm bài");
            }
        }
        if ("TEACHER".equals(a.role()) && !member(a.id(),r.teacherGroupId())) throw new ForbiddenOperationException("Teacher is not assigned to the selected group");
        if (!r.endTime().isAfter(r.startTime())) throw new InvalidRequestException("Exam end time must be after start time");
        validateQuestions(r.teacherGroupId(),r.questions());
        validateExamSettings(r);
        validateClass(r.classId());
        jdbc.update("UPDATE exams SET group_id=?,title=?,description=?,start_time=?,end_time=?,duration_minutes=?,pin=?,randomization_config=CAST(? AS JSONB),answer_release_policy=?,class_id=?,passing_score_10=?,published_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?",r.teacherGroupId(),r.title().trim(),r.description(),Timestamp.from(r.startTime()),Timestamp.from(r.endTime()),r.durationMinutes(),r.pin(),json(r.randomizationConfig()),policy(r.answerReleasePolicy()),r.classId(),r.passingScore10()==null?BigDecimal.valueOf(5):r.passingScore10(),id);
        jdbc.update("DELETE FROM exam_variants WHERE exam_id=?",id);
        jdbc.update("DELETE FROM exam_questions WHERE exam_id=?",id); int order=1;
        for(QuestionPick q:r.questions()) jdbc.update("INSERT INTO exam_questions(exam_id,question_id,question_order,score) VALUES (?,?,?,?)",id,q.questionId(),order++,q.score());
        return getExam(id,a,false,true);
    }
    private void validateQuestions(long groupId,List<QuestionPick> picks) {
        Set<Long> ids=new HashSet<>();
        for(QuestionPick q:picks) {
            if(!ids.add(q.questionId())) throw new InvalidRequestException("Exam cannot contain duplicate questions");
            Integer count=jdbc.queryForObject("SELECT count(*) FROM questions WHERE id=? AND teacher_group_id=?",Integer.class,q.questionId(),groupId);
            if(count==null||count==0) throw new InvalidRequestException("Every exam question must belong to the selected teacher group");
        }
    }
    private String json(RandomizationConfig config) { if(config==null)return null; try{return objectMapper.writeValueAsString(config);}catch(Exception ex){throw new InvalidRequestException("Invalid randomization settings");} }
    private String policy(String value) { String p=value==null||value.isBlank()?"HIDDEN":value; if(!Set.of("HIDDEN","AFTER_EXAM_END","IMMEDIATELY_AFTER_SUBMISSION").contains(p))throw new InvalidRequestException("Invalid answer release policy"); return p; }
    private void validateExamSettings(ExamRequest r) {
        policy(r.answerReleasePolicy());
        if(r.questions()==null||r.questions().isEmpty()) throw new InvalidRequestException("Add candidate questions to the exam");
        if(r.randomizationConfig()!=null) {
            DifficultyMatrix m=r.randomizationConfig().matrix();
            if(m.easy()+m.medium()+m.hard()!=100) throw new InvalidRequestException("Difficulty percentages must total 100");
            if(r.randomizationConfig().questionCount()>r.questions().size()) throw new InvalidRequestException("Question count cannot exceed the selected candidate pool");
            if(r.randomizationConfig().topics().stream().anyMatch(t->t==null||t.isBlank())) throw new InvalidRequestException("Topic names cannot be blank");
        }
    }
    private void validateClass(Long classId) { if(classId==null)return; Integer count=jdbc.queryForObject("SELECT count(*) FROM classes WHERE id=? AND enabled=TRUE",Integer.class,classId); if(count==null||count==0)throw new InvalidRequestException("Selected class does not exist or is disabled"); }
    private record Candidate(long id, String topic, String difficulty, BigDecimal score, double weight) {}
    private void generateVariants(long examId) {
        Integer existing=jdbc.queryForObject("SELECT count(*) FROM exam_variants WHERE exam_id=?",Integer.class,examId);
        if(existing!=null&&existing>0)return;
        RandomizationConfig config=jdbc.queryForObject("SELECT randomization_config FROM exams WHERE id=?",(rs,n)->{
            String value=rs.getString(1); if(value==null)return null; try{return objectMapper.readValue(value,RandomizationConfig.class);}catch(Exception ex){throw new InvalidRequestException("Invalid randomization configuration");}
        },examId);
        List<Candidate> pool=jdbc.query("SELECT q.id,q.topic,q.difficulty,eq.score,1.0/(1+COALESCE((SELECT count(DISTINCT v2.exam_id) FROM exam_variant_questions vq2 JOIN exam_variants v2 ON v2.id=vq2.variant_id JOIN exams e2 ON e2.id=v2.exam_id WHERE vq2.question_id=q.id AND e2.published_at IS NOT NULL AND e2.id<>?),0)) FROM exam_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=?",(rs,n)->new Candidate(rs.getLong(1),rs.getString(2),rs.getString(3),rs.getBigDecimal(4),rs.getDouble(5)),examId,examId);
        if(pool.isEmpty()) throw new InvalidRequestException("Exam has no candidate questions");
        int variants=config==null?1:config.variantCount(), count=config==null?pool.size():config.questionCount();
        Map<String,Integer> targets=config==null?Map.of():difficultyTargets(count,config.matrix());
        Set<String> selectedTopics=config==null?Set.of():new HashSet<>(config.topics());
        if(config!=null) {
            pool=pool.stream().filter(c->selectedTopics.contains(c.topic())).toList();
            for(String difficulty:List.of("EASY","MEDIUM","HARD")) {
                int need=targets.getOrDefault(difficulty,0); long have=pool.stream().filter(c->difficulty.equals(c.difficulty())).count();
                if(have<need) throw new InvalidRequestException("Không đủ câu hỏi độ khó "+difficulty+" trong các chủ đề đã chọn (cần "+need+", có "+have+")");
            }
        }
        Random random=new Random(); Map<Long,Integer> reused=new HashMap<>();
        for(int v=0;v<variants;v++) {
            List<Candidate> picked=new ArrayList<>();
            if(config==null) picked.addAll(pool);
            else for(String difficulty:List.of("EASY","MEDIUM","HARD")) {
                List<Candidate> candidates=pool.stream().filter(c->difficulty.equals(c.difficulty())).toList();
                for(int i=0;i<targets.getOrDefault(difficulty,0);i++) {
                    Candidate choice=weightedPick(candidates,reused,random); picked.add(choice); reused.merge(choice.id(),1,Integer::sum);
                    candidates=candidates.stream().filter(c->c.id()!=choice.id()).toList();
                }
            }
            Collections.shuffle(picked,random);
            long variantId=jdbc.queryForObject("INSERT INTO exam_variants(exam_id,code) VALUES (?,?) RETURNING id",Long.class,examId,variantCode(v));
            int order=1; for(Candidate q:picked) jdbc.update("INSERT INTO exam_variant_questions(variant_id,question_id,question_order,score) VALUES (?,?,?,?)",variantId,q.id(),order++,q.score());
        }
    }
    private Candidate weightedPick(List<Candidate> candidates,Map<Long,Integer> reused,Random random) {
        double total=candidates.stream().mapToDouble(c->c.weight()/(1+reused.getOrDefault(c.id(),0))).sum();
        double target=random.nextDouble()*total;
        for(Candidate c:candidates) { target-=c.weight()/(1+reused.getOrDefault(c.id(),0)); if(target<=0)return c; }
        return candidates.get(candidates.size()-1);
    }
    private Map<String,Integer> difficultyTargets(int count,DifficultyMatrix matrix) {
        int[] percentages={matrix.easy(),matrix.medium(),matrix.hard()}, result=new int[3], remainders=new int[3];
        int allocated=0; for(int i=0;i<3;i++){int raw=count*percentages[i];result[i]=raw/100;remainders[i]=raw%100;allocated+=result[i];}
        while(allocated<count){int best=0;for(int i=1;i<3;i++)if(remainders[i]>remainders[best])best=i;result[best]++;remainders[best]=-1;allocated++;}
        return Map.of("EASY",result[0],"MEDIUM",result[1],"HARD",result[2]);
    }
    private String variantCode(int index) { StringBuilder code=new StringBuilder(); int n=index; do{code.append((char)('A'+n%26));n=n/26-1;}while(n>=0);return code.reverse().toString(); }
    @Transactional
    public ExamView changeStatus(long id,String status,Authentication auth) {
        Actor a=actor(auth); requireRole(a,"TEACHER","ADMIN"); ExamRow row=examRow(id); requireExamEditor(a,row);
        if("PUBLISHED".equals(status)) {
            if ("DRAFT".equals(row.status())) {
                // Công bố từ DRAFT
            } else if ("CLOSED".equals(row.status())) {
                // Cho phép mở lại kỳ thi nếu chưa hết hạn
                if (!Instant.now().isBefore(row.end())) {
                    throw new InvalidRequestException("Kỳ thi đã qua thời gian kết thúc; hãy sửa gia hạn thời gian trước khi mở lại");
                }
            } else {
                throw new InvalidRequestException("Chỉ có thể công bố từ bản nháp hoặc mở lại từ kỳ thi đã đóng");
            }
            Integer variantCount=jdbc.queryForObject("SELECT count(*) FROM exam_variants WHERE exam_id=?",Integer.class,id);
            if(variantCount==null||variantCount==0) generateVariants(id);
        } else if("CLOSED".equals(status)) {
            if(!"PUBLISHED".equals(row.status())) throw new InvalidRequestException("Only published exams can be closed");
        } else if("DRAFT".equals(status)) {
            Integer attempts = jdbc.queryForObject("SELECT count(*) FROM exam_attempts WHERE exam_id=?", Integer.class, id);
            if (attempts != null && attempts > 0) {
                throw new InvalidRequestException("Không thể chuyển về bản nháp vì đã có lượt làm bài");
            }
        } else {
            throw new InvalidRequestException("Trạng thái không hợp lệ: " + status);
        }
        jdbc.update("UPDATE exams SET status=?,published_at=CASE WHEN ?='PUBLISHED' THEN COALESCE(published_at,CURRENT_TIMESTAMP) ELSE published_at END,updated_at=CURRENT_TIMESTAMP WHERE id=?",status,status,id);
        return getExam(id,a,false,true);
    }
    public List<ExamView> list(Long groupId,Authentication auth) {
        Actor a=actor(auth);
        if("STUDENT".equals(a.role())) {
            return jdbc.query("SELECT e.id FROM exams e WHERE e.status='PUBLISHED' AND e.end_time>CURRENT_TIMESTAMP AND (e.class_id IS NULL OR EXISTS(SELECT 1 FROM student_classes sc WHERE sc.class_id=e.class_id AND sc.student_id=?)) ORDER BY e.start_time",(rs,n)->getExam(rs.getLong(1),a,true,false),a.id());
        }
        requireRole(a,"TEACHER","ADMIN");
        String sql="SELECT e.id FROM exams e WHERE (CAST(? AS BIGINT) IS NULL OR e.group_id=CAST(? AS BIGINT)) AND (?='ADMIN' OR EXISTS(SELECT 1 FROM teacher_group_members m WHERE m.group_id=e.group_id AND m.teacher_id=?)) ORDER BY e.start_time DESC";
        return jdbc.query(sql,(rs,n)->getExam(rs.getLong(1),a,false,true),groupId,groupId,a.role(),a.id());
    }
    public ExamView get(long id,Authentication auth) { Actor a=actor(auth); boolean student="STUDENT".equals(a.role()); return getExam(id,a,student,!student); }

    @Transactional
    public AttemptView start(long examId,String pin,Authentication auth) {
        Actor a=actor(auth); requireRole(a,"STUDENT"); ExamRow exam=examRow(examId);
        if(!"PUBLISHED".equals(exam.status()) || Instant.now().isBefore(exam.start()) || !Instant.now().isBefore(exam.end())) throw new InvalidRequestException("This exam is not open");
        requireStudentClass(a,exam);
        if(repository.isPinLocked(examId,a.id())) throw new InvalidRequestException("Too many incorrect PIN attempts; try again in 10 minutes");
        String expected=jdbc.queryForObject("SELECT pin FROM exams WHERE id=?",String.class,examId);
        if(!Objects.equals(pin,expected)) { repository.recordFailedPin(examId,a.id()); throw new InvalidRequestException("Incorrect exam PIN"); }
        repository.clearPinFailures(examId,a.id());
        List<Long> existing=jdbc.query("SELECT id FROM exam_attempts WHERE exam_id=? AND student_id=?",(rs,n)->rs.getLong(1),examId,a.id());
        long attemptId;
        if(!existing.isEmpty()) {
            attemptId=existing.get(0);
            String existingStatus=jdbc.queryForObject("SELECT status FROM exam_attempts WHERE id=?",String.class,attemptId);
            if (!"IN_PROGRESS".equals(existingStatus)) throw new InvalidRequestException("You have already submitted this exam");
        }
        else {
            Instant deadline=Instant.now().plusSeconds(exam.durationMinutes()*60L); if(deadline.isAfter(exam.end())) deadline=exam.end();
            Long variantId=jdbc.queryForObject("SELECT v.id FROM exam_variants v LEFT JOIN (SELECT variant_id,count(*) n FROM exam_attempts WHERE exam_id=? AND variant_id IS NOT NULL GROUP BY variant_id) x ON x.variant_id=v.id WHERE v.exam_id=? ORDER BY COALESCE(x.n,0),random() LIMIT 1",Long.class,examId,examId);
            jdbc.update("INSERT INTO exam_attempts(exam_id,student_id,deadline,status,variant_id) VALUES (?,?,?,'IN_PROGRESS',?) ON CONFLICT(exam_id,student_id) DO NOTHING",examId,a.id(),Timestamp.from(deadline),variantId);
            attemptId=jdbc.queryForObject("SELECT id FROM exam_attempts WHERE exam_id=? AND student_id=?",Long.class,examId,a.id());
        }
        return attempt(attemptId,a);
    }
    public AttemptView getAttempt(long attemptId,Authentication auth) { Actor a=actor(auth); return attempt(attemptId,a); }

    @Transactional
    public void saveAnswer(long attemptId,long questionId,AnswerRequest request,Authentication auth) {
        Actor a=actor(auth); requireRole(a,"STUDENT"); AttemptRow at=lockAttempt(attemptId,a); assertInProgress(at);
        Integer included=jdbc.queryForObject("SELECT count(*) FROM exam_attempts a JOIN exam_variant_questions vq ON vq.variant_id=a.variant_id WHERE a.id=? AND vq.question_id=?",Integer.class,attemptId,questionId);
        if(included==null||included==0) throw new InvalidRequestException("Question is not part of this exam");
        QuestionType type=QuestionType.valueOf(jdbc.queryForObject("SELECT question_type FROM questions WHERE id=?",String.class,questionId));
        List<Long> optionIds=request.optionIds()==null?List.of():request.optionIds();
        if(type==QuestionType.SHORT_ANSWER && !optionIds.isEmpty()) throw new InvalidRequestException("Short answers cannot select options");
        if(type!=QuestionType.SHORT_ANSWER && request.answerText()!=null && !request.answerText().isBlank()) throw new InvalidRequestException("Choice questions cannot submit answer text");
        if(type==QuestionType.SINGLE_CHOICE && optionIds.size()>1) throw new InvalidRequestException("Single choice accepts one answer");
        if(new HashSet<>(optionIds).size()!=optionIds.size()) throw new InvalidRequestException("Duplicate selected options");
        if(!optionIds.isEmpty()) {
            String placeholders=String.join(",", Collections.nCopies(optionIds.size(),"?"));
            List<Object> args=new ArrayList<>(); args.add(questionId); args.addAll(optionIds);
            Integer valid=jdbc.queryForObject("SELECT count(*) FROM options WHERE question_id=? AND id IN ("+placeholders+")",Integer.class,args.toArray());
            if(valid==null||valid!=optionIds.size()) throw new InvalidRequestException("Selected option does not belong to this question");
        }
        Long answerId=jdbc.queryForObject("INSERT INTO exam_answers(attempt_id,question_id,answer_text) VALUES (?,?,?) ON CONFLICT(attempt_id,question_id) DO UPDATE SET answer_text=EXCLUDED.answer_text, answered_at=CURRENT_TIMESTAMP RETURNING id",Long.class,attemptId,questionId,request.answerText());
        jdbc.update("DELETE FROM exam_answer_options WHERE answer_id=?",answerId);
        for(Long option:optionIds) jdbc.update("INSERT INTO exam_answer_options(answer_id,option_id) VALUES (?,?)",answerId,option);
    }

    @Transactional
    public ResultView submit(long attemptId,Authentication auth) {
        Actor a=actor(auth); requireRole(a,"STUDENT"); AttemptRow at=lockAttempt(attemptId,a);
        if(!"IN_PROGRESS".equals(at.status())) return result(attemptId,a,false);
        boolean timedOut=!Instant.now().isBefore(at.deadline());
        String scoreSql="SELECT COALESCE(SUM(eq.score),0), COALESCE(SUM(CASE WHEN q.question_type='SHORT_ANSWER' THEN CASE WHEN "+SHORT_ANSWER_MATCH+" THEN eq.score ELSE 0 END WHEN NOT EXISTS(SELECT option_id FROM exam_answer_options WHERE answer_id=ea.id EXCEPT SELECT id FROM options WHERE question_id=q.id AND is_correct=TRUE) AND NOT EXISTS(SELECT id FROM options WHERE question_id=q.id AND is_correct=TRUE EXCEPT SELECT option_id FROM exam_answer_options WHERE answer_id=ea.id) THEN eq.score ELSE 0 END),0) FROM exam_attempts at JOIN exam_variant_questions eq ON eq.variant_id=at.variant_id JOIN questions q ON q.id=eq.question_id LEFT JOIN exam_answers ea ON ea.question_id=q.id AND ea.attempt_id=? WHERE at.id=?";
        BigDecimal[] totals=jdbc.query(scoreSql,rs->{rs.next();return new BigDecimal[]{rs.getBigDecimal(1),rs.getBigDecimal(2)};},attemptId,attemptId);
        jdbc.update("UPDATE exam_attempts SET status=?,submitted_at=CURRENT_TIMESTAMP,total_score=? WHERE id=? AND status='IN_PROGRESS'",timedOut?"AUTO_SUBMITTED":"SUBMITTED",totals[1],attemptId);
        return result(attemptId,a,false);
    }

    public ResultView result(long attemptId,Authentication auth) { Actor a=actor(auth); requireRole(a,"STUDENT","TEACHER","ADMIN"); return result(attemptId,a,true); }
    public List<ResultView> results(long examId,Authentication auth) {
        Actor a=actor(auth); requireRole(a,"TEACHER","ADMIN"); requireExamEditor(a,examRow(examId));
        return jdbc.query("SELECT id FROM exam_attempts WHERE exam_id=? ORDER BY submitted_at",(rs,n)->result(rs.getLong(1),a,false),examId);
    }
    public List<ResultView> myResults(Authentication auth) {
        Actor a=actor(auth); requireRole(a,"STUDENT");
        return jdbc.query("SELECT id FROM exam_attempts WHERE student_id=? AND status IN ('SUBMITTED','AUTO_SUBMITTED') ORDER BY submitted_at DESC",(rs,n)->result(rs.getLong(1),a,true),a.id());
    }
    public ExamReport report(long examId,Authentication auth) {
        Actor a=actor(auth); requireRole(a,"TEACHER","ADMIN"); requireExamEditor(a,examRow(examId));
        List<ResultView> rows=results(examId,auth); int submitted=rows.size(), passed=(int)rows.stream().filter(r->Boolean.TRUE.equals(r.passed())).count();
        List<ScoreBucket> buckets=new ArrayList<>();
        for(int i=0;i<10;i++){final int floor=i;int count=(int)rows.stream().filter(r->r.scoreOutOf10()!=null && (floor==9?r.scoreOutOf10().compareTo(BigDecimal.valueOf(9))>=0:r.scoreOutOf10().compareTo(BigDecimal.valueOf(floor))>=0&&r.scoreOutOf10().compareTo(BigDecimal.valueOf(floor+1))<0)).count();buckets.add(new ScoreBucket(i+"–"+(i+1),count));}
        BigDecimal avg=rows.stream().map(ResultView::scoreOutOf10).filter(Objects::nonNull).reduce(BigDecimal.ZERO,BigDecimal::add);
        if(submitted>0) avg=avg.divide(BigDecimal.valueOf(submitted),2,java.math.RoundingMode.HALF_UP);
        BigDecimal rate=submitted==0?BigDecimal.ZERO:BigDecimal.valueOf(passed*100.0/submitted).setScale(2,java.math.RoundingMode.HALF_UP);
        String title=jdbc.queryForObject("SELECT title FROM exams WHERE id=?",String.class,examId);
        Long classId=examRow(examId).classId();
        int enrolled=classId==null?submitted:jdbc.queryForObject("SELECT count(*) FROM student_classes sc JOIN users u ON u.id=sc.student_id WHERE sc.class_id=? AND u.role='STUDENT' AND u.enabled=TRUE",Integer.class,classId);
        return new ExamReport(examId,title,enrolled,submitted,Math.max(0,enrolled-submitted),passed,submitted-passed,rate,avg,buckets,rows);
    }
    private ResultView result(long id,Actor a,boolean enforceOwnership) {
        ResultView base=jdbc.query("SELECT at.id,at.exam_id,e.title,u.id,u.username,u.full_name,at.status,at.submitted_at,at.total_score,COALESCE((SELECT SUM(score) FROM exam_variant_questions WHERE variant_id=at.variant_id),0),at.student_id,e.group_id,e.passing_score_10 FROM exam_attempts at JOIN exams e ON e.id=at.exam_id JOIN users u ON u.id=at.student_id WHERE at.id=?",rs->{if(!rs.next()) throw new ResourceNotFoundException("Attempt",id); if("STUDENT".equals(a.role())&&rs.getLong(11)!=a.id())throw new ForbiddenOperationException("You cannot view another student's result"); if("TEACHER".equals(a.role())&&!member(a.id(),rs.getLong(12)))throw new ForbiddenOperationException("You cannot view these results"); BigDecimal score=rs.getBigDecimal(9),total=rs.getBigDecimal(10),normalized=total==null||total.signum()==0?BigDecimal.ZERO:score.multiply(BigDecimal.TEN).divide(total,2,java.math.RoundingMode.HALF_UP); BigDecimal threshold=rs.getBigDecimal(13); return new ResultView(rs.getLong(1),rs.getLong(2),rs.getString(3),rs.getLong(4),rs.getString(5),rs.getString(6),rs.getString(7),rs.getTimestamp(8)==null?null:rs.getTimestamp(8).toInstant(),score,total,normalized,threshold,normalized.compareTo(threshold)>=0,false,List.of());},id);
        if(!"STUDENT".equals(a.role())||!Set.of("SUBMITTED","AUTO_SUBMITTED").contains(base.status()))return base;
        String policy=jdbc.queryForObject("SELECT answer_release_policy FROM exams WHERE id=?",String.class,base.examId());
        Instant end=jdbc.queryForObject("SELECT end_time FROM exams WHERE id=?",(rs,n)->rs.getTimestamp(1).toInstant(),base.examId());
        boolean visible="IMMEDIATELY_AFTER_SUBMISSION".equals(policy)||("AFTER_EXAM_END".equals(policy)&&!Instant.now().isBefore(end));
        if(!visible)return base;
        List<AnswerReview> details=jdbc.query("SELECT vq.question_id,q.content,q.question_type,vq.score,ea.id,ea.answer_text,at.id FROM exam_attempts at JOIN exam_variant_questions vq ON vq.variant_id=at.variant_id JOIN questions q ON q.id=vq.question_id LEFT JOIN exam_answers ea ON ea.attempt_id=at.id AND ea.question_id=q.id WHERE at.id=? ORDER BY vq.question_order",(rs,n)->{
            long qid=rs.getLong(1); Long answerId=(Long)rs.getObject(5); String answerText=rs.getString(6);
            List<String> correct=jdbc.query("SELECT content FROM options WHERE question_id=? AND is_correct=TRUE ORDER BY option_order",(o,on)->o.getString(1),qid);
            List<String> selected=answerId==null?List.of():jdbc.query("SELECT o.content FROM exam_answer_options a JOIN options o ON o.id=a.option_id WHERE a.answer_id=? ORDER BY o.option_order",(o,on)->o.getString(1),answerId);
            boolean shortAnswer="SHORT_ANSWER".equals(rs.getString(3));
            boolean isCorrect=shortAnswer?correct.stream().anyMatch(c->c.trim().equalsIgnoreCase(Objects.toString(answerText,"").trim())):new HashSet<>(selected).equals(new HashSet<>(correct));
            BigDecimal max=rs.getBigDecimal(4); return new AnswerReview(qid,rs.getString(2),selected,correct,answerText,isCorrect,isCorrect?max:BigDecimal.ZERO,max);
        },id);
        return new ResultView(base.attemptId(),base.examId(),base.examTitle(),base.studentId(),base.studentUsername(),base.studentName(),base.status(),base.submittedAt(),base.score(),base.totalScore(),base.scoreOutOf10(),base.passingScore10(),base.passed(),true,details);
    }
    private record AttemptRow(long id,long examId,long studentId,Instant deadline,String status,long variantId) {}
    private AttemptRow lockAttempt(long id,Actor a) {
        return jdbc.query("SELECT id,exam_id,student_id,deadline,status,variant_id FROM exam_attempts WHERE id=? FOR UPDATE",rs->{if(!rs.next())throw new ResourceNotFoundException("Attempt",id);if("STUDENT".equals(a.role())&&rs.getLong("student_id")!=a.id())throw new ForbiddenOperationException("Attempt belongs to another student");return new AttemptRow(rs.getLong("id"),rs.getLong("exam_id"),rs.getLong("student_id"),rs.getTimestamp("deadline").toInstant(),rs.getString("status"),rs.getLong("variant_id"));},id);
    }
    private void assertInProgress(AttemptRow at) { if(!"IN_PROGRESS".equals(at.status()))throw new InvalidRequestException("Attempt is already submitted"); if(!Instant.now().isBefore(at.deadline()))throw new InvalidRequestException("Attempt deadline has passed"); }
    private AttemptView attempt(long id,Actor a) {
        AttemptRow at=jdbc.query("SELECT id,exam_id,student_id,deadline,status,variant_id FROM exam_attempts WHERE id=?",rs->{if(!rs.next())throw new ResourceNotFoundException("Attempt",id);if("STUDENT".equals(a.role())&&rs.getLong("student_id")!=a.id())throw new ForbiddenOperationException("Attempt belongs to another student");return new AttemptRow(rs.getLong("id"),rs.getLong("exam_id"),rs.getLong("student_id"),rs.getTimestamp("deadline").toInstant(),rs.getString("status"),rs.getLong("variant_id"));},id);
        List<SavedAnswer> answers=jdbc.query("SELECT id,question_id,answer_text FROM exam_answers WHERE attempt_id=?",rs->{List<SavedAnswer> out=new ArrayList<>();while(rs.next()){long answerId=rs.getLong(1);List<Long> opts=jdbc.query("SELECT option_id FROM exam_answer_options WHERE answer_id=? ORDER BY option_id",(o,n)->o.getLong(1),answerId);out.add(new SavedAnswer(rs.getLong(2),opts,rs.getString(3)));}return out;},id);
        Integer answeredCount=jdbc.queryForObject("SELECT count(*) FROM exam_answers WHERE attempt_id=? AND (answer_text IS NOT NULL OR EXISTS(SELECT 1 FROM exam_answer_options ao WHERE ao.answer_id=exam_answers.id))",Integer.class,id);
        if("TEACHER".equals(a.role())) requireExamEditor(a,examRow(at.examId()));
        if("STUDENT".equals(a.role())&&!"IN_PROGRESS".equals(at.status())) {
            String code=jdbc.queryForObject("SELECT code FROM exam_variants WHERE id=?",String.class,at.variantId());
            return new AttemptView(at.id(),at.examId(),at.deadline(),at.status(),code,answeredCount==null?0:answeredCount,getExam(at.examId(),a,true,false,at.variantId()),List.of());
        }
        String code=jdbc.queryForObject("SELECT code FROM exam_variants WHERE id=?",String.class,at.variantId());
        return new AttemptView(at.id(),at.examId(),at.deadline(),at.status(),code,answeredCount==null?0:answeredCount,getExam(at.examId(),a,"STUDENT".equals(a.role()),true,at.variantId()),answers);
    }
    private record ExamRow(long id,long groupId,long creator,String status,int durationMinutes,Instant start,Instant end,Long classId) {}
    private ExamRow examRow(long id) { return jdbc.query("SELECT id,group_id,created_by,status,duration_minutes,start_time,end_time,class_id FROM exams WHERE id=?",rs->{if(!rs.next())throw new ResourceNotFoundException("Exam",id);return new ExamRow(rs.getLong(1),rs.getLong(2),rs.getLong(3),rs.getString(4),rs.getInt(5),rs.getTimestamp(6).toInstant(),rs.getTimestamp(7).toInstant(),(Long)rs.getObject(8));},id); }
    private void requireStudentClass(Actor a,ExamRow exam) { if(exam.classId()!=null){Integer member=jdbc.queryForObject("SELECT count(*) FROM student_classes WHERE student_id=? AND class_id=?",Integer.class,a.id(),exam.classId());if(member==null||member==0)throw new ForbiddenOperationException("You are not enrolled in the class assigned to this exam");} }
    public List<ClassView> classes(Authentication auth) { Actor a=actor(auth); requireRole(a,"TEACHER","ADMIN"); return jdbc.query("SELECT id,code,name FROM classes WHERE enabled=TRUE ORDER BY code",(rs,n)->new ClassView(rs.getLong(1),rs.getString(2),rs.getString(3))); }
    private void requireExamEditor(Actor a,ExamRow e) { if("ADMIN".equals(a.role()))return; if(!"TEACHER".equals(a.role())||!member(a.id(),e.groupId()))throw new ForbiddenOperationException("You do not manage this exam"); }
    private ExamView getExam(long id,Actor a,boolean studentView,boolean includeQuestions) { return getExam(id,a,studentView,includeQuestions,null); }
    private ExamView getExam(long id,Actor a,boolean studentView,boolean includeQuestions,Long variantId) {
        ExamRow e=examRow(id); if(studentView){if("DRAFT".equals(e.status()))throw new ResourceNotFoundException("Exam",id);requireStudentClass(a,e);} else if("TEACHER".equals(a.role()))requireExamEditor(a,e);
        String title=jdbc.queryForObject("SELECT title FROM exams WHERE id=?",String.class,id); String desc=jdbc.queryForObject("SELECT description FROM exams WHERE id=?",String.class,id);
        String pin=studentView?null:jdbc.queryForObject("SELECT pin FROM exams WHERE id=?",String.class,id);
        RandomizationConfig config=jdbc.queryForObject("SELECT randomization_config FROM exams WHERE id=?",(rs,n)->{String raw=rs.getString(1);if(raw==null)return null;try{return objectMapper.readValue(raw,RandomizationConfig.class);}catch(Exception ex){return null;}},id);
        Integer questionCount=variantId==null?jdbc.queryForObject("SELECT count(*) FROM exam_questions WHERE exam_id=?",Integer.class,id):jdbc.queryForObject("SELECT count(*) FROM exam_variant_questions WHERE variant_id=?",Integer.class,variantId);
        BigDecimal totalPoints=variantId==null?jdbc.queryForObject("SELECT COALESCE(sum(score),0) FROM exam_questions WHERE exam_id=?",BigDecimal.class,id):jdbc.queryForObject("SELECT COALESCE(sum(score),0) FROM exam_variant_questions WHERE variant_id=?",BigDecimal.class,variantId);
        if(studentView&&variantId==null&&config!=null) { questionCount=config.questionCount(); totalPoints=BigDecimal.valueOf(config.questionCount()); }
        String questionSql=variantId==null?"SELECT q.id,eq.question_order,q.content,q.question_type,eq.score FROM exam_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=? ORDER BY eq.question_order":"SELECT q.id,eq.question_order,q.content,q.question_type,eq.score FROM exam_variant_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.variant_id=? ORDER BY eq.question_order";
        List<ExamQuestionView> qs=includeQuestions ? jdbc.query(questionSql,(rs,n)->{
            long qid=rs.getLong(1); List<OptionView> opts=jdbc.query("SELECT id,content,option_order FROM options WHERE question_id=? ORDER BY option_order",(o,on)->new OptionView(o.getLong(1),o.getString(2),o.getInt(3)),qid);
            return new ExamQuestionView(qid,rs.getInt(2),rs.getString(3),QuestionType.valueOf(rs.getString(4)),rs.getBigDecimal(5),opts);
        },variantId==null?id:variantId) : List.of();
        String release=jdbc.queryForObject("SELECT answer_release_policy FROM exams WHERE id=?",String.class,id);
        BigDecimal passing=jdbc.queryForObject("SELECT passing_score_10 FROM exams WHERE id=?",BigDecimal.class,id);
        return new ExamView(id,e.groupId(),title,desc,e.start(),e.end(),e.durationMinutes(),e.status(),pin,questionCount,totalPoints,qs,config,release,e.classId(),passing);
    }
    @Scheduled(fixedDelay=5000)
    @Transactional
    public void finalizeExpiredAttempts() {
        List<Long> expired=jdbc.query("SELECT id FROM exam_attempts WHERE status='IN_PROGRESS' AND deadline<=CURRENT_TIMESTAMP ORDER BY id LIMIT 100",(rs,n)->rs.getLong(1));
        for(Long id:expired) {
            List<Long> student=jdbc.query("SELECT student_id FROM exam_attempts WHERE id=?",(rs,n)->rs.getLong(1),id);
            if(!student.isEmpty()) {
                try { submitAsSystem(id); } catch(Exception ignored) { /* retry on the next scheduler pass */ }
            }
        }
    }
    private void submitAsSystem(long id) {
        AttemptRow at=jdbc.query("SELECT id,exam_id,student_id,deadline,status,variant_id FROM exam_attempts WHERE id=? FOR UPDATE",rs->{if(!rs.next())return null;return new AttemptRow(rs.getLong(1),rs.getLong(2),rs.getLong(3),rs.getTimestamp(4).toInstant(),rs.getString(5),rs.getLong(6));},id);
        if(at==null||!"IN_PROGRESS".equals(at.status()))return;
        String scoreSql="SELECT COALESCE(SUM(CASE WHEN q.question_type='SHORT_ANSWER' THEN CASE WHEN "+SHORT_ANSWER_MATCH+" THEN eq.score ELSE 0 END WHEN NOT EXISTS(SELECT option_id FROM exam_answer_options WHERE answer_id=ea.id EXCEPT SELECT id FROM options WHERE question_id=q.id AND is_correct=TRUE) AND NOT EXISTS(SELECT id FROM options WHERE question_id=q.id AND is_correct=TRUE EXCEPT SELECT option_id FROM exam_answer_options WHERE answer_id=ea.id) THEN eq.score ELSE 0 END),0) FROM exam_variant_questions eq JOIN questions q ON q.id=eq.question_id LEFT JOIN exam_answers ea ON ea.question_id=q.id AND ea.attempt_id=? WHERE eq.variant_id=?";
        BigDecimal score=jdbc.queryForObject(scoreSql,BigDecimal.class,id,at.variantId());
        jdbc.update("UPDATE exam_attempts SET status='AUTO_SUBMITTED',submitted_at=CURRENT_TIMESTAMP,total_score=? WHERE id=? AND status='IN_PROGRESS'",score,id);
    }
}
