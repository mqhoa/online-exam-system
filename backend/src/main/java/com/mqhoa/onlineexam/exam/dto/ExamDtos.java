package com.mqhoa.onlineexam.exam.dto;

import com.mqhoa.onlineexam.question.QuestionType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class ExamDtos {
    private ExamDtos() {}
    public record QuestionPick(@Positive long questionId, @NotNull @DecimalMin("0.01") BigDecimal score) {}
    public record DifficultyMatrix(@Min(0) @Max(100) int easy, @Min(0) @Max(100) int medium, @Min(0) @Max(100) int hard) {}
    public record RandomizationConfig(@NotEmpty List<@Size(max=120) String> topics, @Positive int questionCount,
            @Min(1) @Max(50) int variantCount, @NotNull @Valid DifficultyMatrix matrix) {}
    public record ExamRequest(@Positive long teacherGroupId, @NotBlank @Size(max=255) String title,
            String description, @NotNull Instant startTime, @NotNull Instant endTime,
            @Positive int durationMinutes, @NotBlank @Size(max=20) String pin,
            @NotEmpty @Size(max=500) List<@Valid QuestionPick> questions,
            @Valid RandomizationConfig randomizationConfig, String answerReleasePolicy,
            Long classId, @DecimalMin("0") @DecimalMax("10") BigDecimal passingScore10) {
        public ExamRequest(long teacherGroupId, String title, String description, Instant startTime, Instant endTime,
                int durationMinutes, String pin, List<QuestionPick> questions) {
            this(teacherGroupId, title, description, startTime, endTime, durationMinutes, pin, questions, null, "HIDDEN", null, BigDecimal.valueOf(5));
        }
    }
    public record AnswerRequest(@NotNull List<@Positive Long> optionIds, String answerText) {}
    public record PinRequest(String pin) {}
    public record OptionView(long id, String content, int position) {}
    public record ExamQuestionView(long id, int position, String content, QuestionType questionType,
            BigDecimal score, List<OptionView> options) {}
    public record ExamView(long id, long teacherGroupId, String title, String description,
            Instant startTime, Instant endTime, int durationMinutes, String status, String pin,
            int totalQuestionCount, BigDecimal totalPoints, List<ExamQuestionView> questions,
            RandomizationConfig randomizationConfig, String answerReleasePolicy, Long classId, BigDecimal passingScore10) {}
    public record SavedAnswer(long questionId, List<Long> optionIds, String answerText) {}
    public record AttemptView(long id, long examId, Instant deadline, String status,
            String examCode, int answeredCount, ExamView exam, List<SavedAnswer> answers) {}
    public record ResultView(long attemptId, long examId, String examTitle, long studentId,
            String studentUsername, String studentName, String status,
            Instant submittedAt, BigDecimal score, BigDecimal totalScore, BigDecimal scoreOutOf10, BigDecimal passingScore10, Boolean passed,
            boolean answerDetailsVisible, List<AnswerReview> answerDetails) {}
    public record AnswerReview(long questionId, String questionContent, List<String> selectedOptions,
            List<String> correctOptions, String answerText, boolean correct, BigDecimal score, BigDecimal maxScore) {}
    public record ScoreBucket(String label, int count) {}
    public record ExamReport(long examId, String examTitle, int enrolledCount, int submittedCount, int notSubmittedCount, int passedCount, int failedCount,
            BigDecimal passRatePercent, BigDecimal averageScore10, List<ScoreBucket> scoreDistribution, List<ResultView> results) {}
    public record ClassView(long id, String code, String name) {}
}
