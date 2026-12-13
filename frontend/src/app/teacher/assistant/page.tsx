"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Bot, FileUp, Send, Trash2 } from "lucide-react";
import { TeacherShell } from "@/components/TeacherShell";
import { apiFetch } from "@/lib/api";

const SAMPLE_PROMPTS = [
  "Which students in my subject need attention?",
  "What is the class average and attendance summary?",
  "Which topic has the highest learning gap?",
  "Generate 5 quiz questions from my uploaded notes",
];

export default function TeacherAssistantPage() {
  const [subjects, setSubjects] = useState<any[]>([]);
  const [subjectId, setSubjectId] = useState<string>("");
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<any[]>([
    {
      role: "assistant",
      text: "I am your role-restricted AI Teaching Assistant. I only access your assigned AIML subjects and shared teaching materials.",
    },
  ]);
  const [docs, setDocs] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadDocs = () => apiFetch("/documents").then(setDocs).catch(() => {});

  useEffect(() => {
    apiFetch("/subjects")
      .then((all) => {
        const mine = all.filter((s: any) => s.is_assigned_to_me);
        setSubjects(mine);
        if (mine[0]) setSubjectId(String(mine[0].id));
      })
      .catch(() => {});
    loadDocs();
    apiFetch<{ items: any[] }>("/ai-teaching-assistant/history")
      .then((res) => {
        if (res.items && res.items.length > 0) {
          setMessages(res.items);
        }
      })
      .catch(() => {});
  }, []);

  const ask = async (qText: string) => {
    setMessages((m) => [...m, { role: "user", text: qText }]);
    setSending(true);
    try {
      const res = await apiFetch("/ai-teaching-assistant/chat", {
        method: "POST",
        body: JSON.stringify({
          prompt: qText,
          subject_id: subjectId ? Number(subjectId) : null,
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
    const fd = new FormData();
    fd.append("file", file);
    fd.append("visibility", "subject_shared");
    if (subjectId) fd.append("subject_id", subjectId);
    try {
      await apiFetch("/documents/upload", { method: "POST", body: fd });
      await loadDocs();
    } catch (err: any) {
      setDocError(err.message || "Unable to upload teaching material");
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
      setDocError(err.message || "Unable to delete material");
    }
  };

  return (
    <TeacherShell
      title="AI Teaching Assistant & Ask PerformAI"
      subtitle="Subject-scoped Gemini class intelligence, quiz generation, and shared syllabus RAG"
    >
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="flex min-h-[540px] min-w-0 flex-col rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-col gap-3 border-b border-[#1F5563] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 shrink-0 text-[#F4B223]" strokeWidth={1.5} />
              <h2 className="font-grotesk text-base font-semibold">Subject-Scoped Assistant</h2>
            </div>
            <select
              aria-label="Filter by assigned subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="h-10 w-full min-w-0 max-w-full rounded-lg border border-[#1F5563] bg-[#072A33] px-3 text-xs text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223] sm:w-auto sm:max-w-[260px]"
            >
              <option value="">All my assigned subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                className="rounded-lg border border-[#1F5563] bg-[#072A33] px-3 py-1.5 text-[11px] text-[#B5CBD0] transition-colors duration-150 hover:border-[#F4B223] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="my-4 max-h-[360px] flex-1 space-y-3 overflow-y-auto pr-1">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-4 text-sm ${
                  m.role === "user"
                    ? "ml-auto max-w-[85%] bg-[#F4B223] font-medium text-[#072A33]"
                    : "max-w-[92%] border border-[#1F5563] bg-[#072A33] text-[#FBF6E9]"
                }`}
              >
                {m.warning && (
                  <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-950/70 px-3 py-2 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>{m.warning}</span>
                  </div>
                )}
                <p className="whitespace-pre-line text-xs leading-relaxed sm:text-sm">{m.text}</p>
                {m.citations && m.citations.length > 0 && (
                  <div className="mt-2 border-t border-[#1F5563] pt-2 text-[11px] text-[#B5CBD0]">
                    <strong className="text-[#F4B223]">Sources:</strong>{" "}
                    {m.citations.map((c: any) => `${c.filename} (${c.page_or_section})`).join(" · ")}
                  </div>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (prompt.trim() && !sending) {
                const q = prompt.trim();
                setPrompt("");
                ask(q);
              }
            }}
            className="flex min-w-0 gap-2"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask about your assigned class, gaps, or uploaded syllabus PDFs"
              className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#1F5563] bg-[#072A33] px-3.5 text-sm text-[#FBF6E9] placeholder:text-[#B5CBD0]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            />
            <button
              type="submit"
              disabled={sending}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-[#F4B223] px-4 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
            >
              <Send className="h-4 w-4" strokeWidth={1.5} />
              <span>{sending ? "Sending" : "Send"}</span>
            </button>
          </form>
        </section>

        {/* Shared Course Materials */}
        <section className="min-w-0 rounded-2xl border border-[#1F5563] bg-[#0C3A46] p-5 sm:p-6 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-grotesk text-base font-semibold">Subject Materials</h2>
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#F4B223] px-3 text-xs font-semibold text-[#072A33] transition-colors duration-150 hover:bg-[#f6bf47] focus-within:ring-2 focus-within:ring-[#F4B223]">
              <FileUp className="h-4 w-4" strokeWidth={1.5} />
              <span>{uploading ? "Uploading..." : "Share PDF/Notes"}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.csv,.xlsx"
                className="sr-only"
                onChange={handleUpload}
              />
            </label>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#B5CBD0]">
            Uploaded materials are shared with students enrolled in the selected subject and indexed
            for RAG citations.
          </p>
          {docError && (
            <p role="alert" className="mt-3 text-xs text-[#F4B223]">
              {docError}
            </p>
          )}
          <div className="mt-4 max-h-96 space-y-2 overflow-y-auto">
            {docs.length === 0 ? (
              <p className="text-xs text-[#B5CBD0]/70">No materials uploaded yet.</p>
            ) : (
              docs.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#1F5563] bg-[#072A33] px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{d.filename}</p>
                    <p className="font-mono text-[11px] tabular-nums text-[#B5CBD0]">
                      {d.visibility} · {d.chunk_count} chunks
                    </p>
                  </div>
                  {d.is_mine && (
                    <button
                      type="button"
                      onClick={() => deleteDoc(d.id)}
                      aria-label={`Delete ${d.filename}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#B5CBD0] transition-colors duration-150 hover:bg-[#0C3A46] hover:text-[#FBF6E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B223]"
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </TeacherShell>
  );
}
