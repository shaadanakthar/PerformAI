"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  FileUp,
  MessageSquareText,
  Send,
  Trash2,
} from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/api";

export default function StudentMentorPage() {
  const [subjects, setSubjects] = useState<any[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<any[]>([
    {
      role: "assistant",
      text: "I am your PerformAI Academic Mentor. Ask me to explain a topic, plan your revision, or answer questions from your uploaded study notes.",
    },
  ]);
  const [sending, setSending] = useState(false);
  const [docs, setDocs] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<any>(null);
  const [quizDifficulty, setQuizDifficulty] = useState<string>("adaptive");
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<any>(null);

  const loadDocs = () => apiFetch("/documents").then(setDocs).catch(() => {});

  useEffect(() => {
    apiFetch("/subjects")
      .then((all) => {
        setSubjects(all.filter((s: any) => s.is_enrolled));
      })
      .catch(() => {});
    loadDocs();
    apiFetch<{ items: any[] }>("/ai-mentor/history")
      .then((res) => {
        if (res.items && res.items.length > 0) {
          setMessages(res.items);
        }
      })
      .catch(() => {});
  }, []);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || sending) return;
    const q = prompt.trim();
    setPrompt("");
    setMessages((m) => [...m, { role: "user", text: q }]);
    setSending(true);
    try {
      const res = await apiFetch("/ai-mentor/chat", {
        method: "POST",
        body: JSON.stringify({
          prompt: q,
          subject_id: selectedSubject ? Number(selectedSubject) : null,
        }),
      });
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: res.answer,
          warning: res.warning,
          citations: res.citations || [],
        },
      ]);
    } catch (err: any) {
      setMessages((m) => [...m, { role: "assistant", text: err.message }]);
    } finally {
      setSending(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setDocError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("visibility", "private");
      if (selectedSubject) fd.append("subject_id", selectedSubject);
      await apiFetch("/documents/upload", { method: "POST", body: fd });
      await loadDocs();
    } catch (err: any) {
      setDocError(err.message || "Unable to upload document");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const deleteDoc = async (docId: number) => {
    setDocError(null);
    try {
      await apiFetch(`/documents/${docId}`, { method: "DELETE" });
      await loadDocs();
    } catch (err: any) {
      setDocError(err.message || "Unable to remove document");
    }
  };

  const generateQuiz = async () => {
    const targetSubj = selectedSubject ? Number(selectedSubject) : subjects[0]?.id;
    if (!targetSubj || quizLoading) return;
    setQuizLoading(true);
    setQuizError(null);
    setQuizResult(null);
    setAnswers({});
    try {
      const res = await apiFetch("/ai-mentor/quiz/generate", {
        method: "POST",
        body: JSON.stringify({
          subject_id: targetSubj,
          difficulty: quizDifficulty,
          num_questions: 4,
        }),
      });
      setQuiz(res);
    } catch (err: any) {
      setQuizError(err.message || "Unable to generate quiz");
    } finally {
      setQuizLoading(false);
    }
  };

  const submitQuiz = async () => {
    if (!quiz || quizSubmitting) return;
    setQuizSubmitting(true);
    setQuizError(null);
    try {
      const res = await apiFetch(`/ai-mentor/quiz/${quiz.quiz_id}/submit`, {
        method: "POST",
        body: JSON.stringify({ answers }),
      });
      setQuizResult(res);
    } catch (err: any) {
      setQuizError(err.message || "Unable to submit quiz");
    } finally {
      setQuizSubmitting(false);
    }
  };

  return (
    <StudentShell>
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Chat Column */}
        <section className="flex min-h-[540px] min-w-0 flex-col rounded-2xl bg-[#F6EEDC] p-5 text-[#0F1B3D] sm:p-6 lg:col-span-8">
          <div className="flex flex-col gap-3 border-b border-[#0F1B3D]/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 shrink-0 text-[#B5381A]" strokeWidth={1.5} />
              <h1 className="font-fraunces text-2xl font-semibold">AI Academic Mentor</h1>
            </div>
            <select
              aria-label="Filter by enrolled subject"
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value)}
              className="h-10 w-full min-w-0 rounded-lg border border-[#0F1B3D]/20 bg-white px-3 text-xs font-medium text-[#0F1B3D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D] sm:w-auto sm:max-w-[260px]"
            >
              <option value="">All my subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="my-4 max-h-[380px] flex-1 space-y-3 overflow-y-auto pr-1">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-4 text-sm ${
                  m.role === "user"
                    ? "ml-auto max-w-[85%] bg-[#0F1B3D] text-[#F6EEDC]"
                    : "max-w-[92%] border border-[#0F1B3D]/10 bg-white text-[#0F1B3D]"
                }`}
              >
                {m.warning && (
                  <div className="mb-2 flex items-start gap-2 rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>{m.warning}</span>
                  </div>
                )}
                <p className="whitespace-pre-line leading-relaxed">{m.text}</p>
                {m.citations && m.citations.length > 0 && (
                  <div className="mt-3 border-t border-[#0F1B3D]/10 pt-2">
                    <p className="text-[11px] font-semibold text-[#B5381A]">Sources referenced:</p>
                    <ul className="mt-1 space-y-1 text-[11px] text-[#0F1B3D]/75">
                      {m.citations.map((c: any, ci: number) => (
                        <li key={ci}>
                          • <strong>{c.filename}</strong> ({c.page_or_section})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={sendMessage} className="flex min-w-0 gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask about a topic, your progress, or an uploaded PDF"
              className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#0F1B3D]/20 bg-white px-3.5 text-sm text-[#0F1B3D] placeholder:text-[#0F1B3D]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
            />
            <button
              type="submit"
              disabled={sending}
              aria-label="Send message to AI Mentor"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-[#FF7A59] px-4 text-sm font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-[#ff8d70] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
            >
              <Send className="h-4 w-4" strokeWidth={1.5} />
              <span>{sending ? "Sending" : "Ask"}</span>
            </button>
          </form>
        </section>

        {/* Private Study Documents + Adaptive Quiz */}
        <div className="min-w-0 space-y-6 lg:col-span-4">
          <section className="rounded-2xl bg-[#F6EEDC] p-5 text-[#0F1B3D] sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-fraunces text-lg font-semibold">My Study Materials</h2>
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F1B3D] px-3 text-xs font-semibold text-[#F6EEDC] transition-colors duration-150 hover:bg-[#192b5e] focus-within:ring-2 focus-within:ring-[#FF7A59]">
                <FileUp className="h-4 w-4" strokeWidth={1.5} />
                <span>{uploading ? "Indexing..." : "Upload"}</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.csv,.xlsx"
                  className="sr-only"
                  onChange={handleUpload}
                />
              </label>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#0F1B3D]/70">
              Student uploads remain private to you by default and are indexed for cited tutoring.
            </p>
            {docError && (
              <p
                role="alert"
                className="mt-2.5 rounded-lg border border-[#FF7A59]/40 bg-[#FF7A59]/10 px-3 py-2 text-xs text-[#9F2D12]"
              >
                {docError}
              </p>
            )}
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
              {docs.length === 0 ? (
                <p className="py-2 text-xs text-[#0F1B3D]/60">No documents uploaded yet.</p>
              ) : (
                docs.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#0F1B3D]/10 bg-white/80 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{d.filename}</p>
                      <p className="text-[11px] tabular-nums text-[#0F1B3D]/65">
                        {d.visibility === "private" ? "Private" : "Shared by faculty"} ·{" "}
                        {d.chunk_count} chunks
                      </p>
                    </div>
                    {d.is_mine && (
                      <button
                        type="button"
                        aria-label={`Delete ${d.filename}`}
                        onClick={() => deleteDoc(d.id)}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#B5381A] transition-colors duration-150 hover:bg-[#FF7A59]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-2xl bg-[#F6EEDC] p-5 text-[#0F1B3D] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookMarked className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
                <h2 className="font-fraunces text-lg font-semibold">Adaptive Quiz</h2>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Quiz difficulty"
                  value={quizDifficulty}
                  onChange={(e) => setQuizDifficulty(e.target.value)}
                  className="h-10 rounded-lg border border-[#0F1B3D]/20 bg-white px-2.5 text-xs font-medium text-[#0F1B3D]"
                >
                  <option value="adaptive">Adaptive</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
                <button
                  type="button"
                  disabled={quizLoading || subjects.length === 0}
                  onClick={generateQuiz}
                  className="min-h-[40px] rounded-lg bg-[#FF7A59] px-3.5 text-xs font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-[#ff8d70] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
                >
                  {quizLoading ? "Building..." : "New quiz"}
                </button>
              </div>
            </div>

            {quizError && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-[#FF7A59]/40 bg-[#FF7A59]/10 px-3 py-2 text-xs text-[#9F2D12]"
              >
                {quizError}
              </p>
            )}

            {quiz && (
              <div className="mt-4 space-y-3">
                <p className="text-xs font-semibold">{quiz.title}</p>
                {quiz.questions.map((q: any) => (
                  <div
                    key={q.id}
                    className="rounded-xl border border-[#0F1B3D]/10 bg-white/85 p-3 text-xs"
                  >
                    <p className="font-semibold leading-relaxed">{q.question}</p>
                    <div className="mt-2 space-y-1">
                      {q.options.map((opt: string, oi: number) => (
                        <label
                          key={oi}
                          className="flex cursor-pointer items-center gap-2 rounded py-1 hover:bg-[#0F1B3D]/[0.04]"
                        >
                          <input
                            type="radio"
                            name={q.id}
                            checked={answers[q.id] === oi}
                            onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                            className="accent-[#0F1B3D]"
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={quizSubmitting}
                  onClick={submitQuiz}
                  className="min-h-[44px] w-full rounded-lg bg-[#0F1B3D] text-xs font-semibold text-[#F6EEDC] transition-colors duration-150 hover:bg-[#192b5e] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7A59]"
                >
                  {quizSubmitting ? "Submitting..." : "Submit quiz"}
                </button>
                {quizResult && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 rounded-lg bg-emerald-100 p-3 text-xs font-semibold tabular-nums text-emerald-950">
                      <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                      <span>
                        Score: {quizResult.score}/{quizResult.max_score} ({quizResult.percentage}%) ·{" "}
                        {quizResult.difficulty}
                      </span>
                    </div>
                    {(quizResult.feedback || []).map((fb: any) => (
                      <div
                        key={fb.id}
                        className={`rounded-lg border p-2.5 text-[11px] ${
                          fb.correct
                            ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                            : "border-[#FF7A59]/40 bg-[#FF7A59]/10 text-[#0F1B3D]"
                        }`}
                      >
                        <p className="font-semibold">
                          {fb.id.toUpperCase()}: {fb.correct ? "Correct" : `Correct answer: ${fb.correct_option}`}
                        </p>
                        <p className="mt-0.5 opacity-85">{fb.explanation}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </StudentShell>
  );
}
