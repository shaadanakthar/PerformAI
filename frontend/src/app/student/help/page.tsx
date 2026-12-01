"use client";

import { useState } from "react";
import { HelpCircle, Send } from "lucide-react";
import { StudentShell } from "@/components/StudentShell";
import { apiFetch } from "@/lib/api";

const SAMPLE_PROMPTS = [
  "Which subject should I focus on this week?",
  "Explain my recent performance",
  "Create a study plan for my upcoming exams",
  "How does IA3 recovery work?",
];

export default function StudentHelpPage() {
  const [prompt, setPrompt] = useState("");
  const [reply, setReply] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const ask = async (text: string) => {
    setLoading(true);
    setError(null);
    setPrompt(text);
    try {
      const res = await apiFetch("/ask-performai", {
        method: "POST",
        body: JSON.stringify({ prompt: text }),
      });
      setReply(res);
    } catch (err: any) {
      setError(err.message || "Unable to fetch guidance right now");
    } finally {
      setLoading(false);
    }
  };

  return (
    <StudentShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <section className="rounded-2xl bg-[#F6EEDC] p-6 text-[#0F1B3D] sm:p-8">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[#B5381A]" strokeWidth={1.5} />
            <h1 className="font-fraunces text-2xl font-semibold">Ask PerformAI</h1>
          </div>
          <p className="mt-1.5 text-sm text-[#0F1B3D]/75">
            Academic guidance grounded strictly in your personal attendance, marks, and study records.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => ask(q)}
                className="min-h-[36px] rounded-lg border border-[#0F1B3D]/15 bg-white px-3 text-xs font-medium text-[#0F1B3D] transition-colors duration-150 hover:border-[#0F1B3D]/35 hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (prompt.trim()) ask(prompt.trim());
            }}
            className="mt-5 flex min-w-0 gap-2"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask about your subjects, study plan, or VTU rules"
              className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[#0F1B3D]/20 bg-white px-4 text-sm text-[#0F1B3D] placeholder:text-[#0F1B3D]/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg bg-[#FF7A59] px-5 text-sm font-semibold text-[#0F1B3D] transition-colors duration-150 hover:bg-[#ff8d70] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F1B3D]"
            >
              <Send className="h-4 w-4" strokeWidth={1.5} />
              <span>{loading ? "Thinking..." : "Ask"}</span>
            </button>
          </form>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-[#FF7A59]/40 bg-[#FF7A59]/10 px-4 py-3 text-xs font-medium text-[#9F2D12]"
            >
              {error}
            </p>
          )}

          {reply && (
            <div className="mt-6 rounded-xl border border-[#0F1B3D]/10 bg-white p-5 text-sm leading-relaxed">
              {reply.warning && (
                <p className="mb-3 rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-950">
                  {reply.warning}
                </p>
              )}
              <p className="whitespace-pre-line">{reply.answer}</p>
            </div>
          )}
        </section>
      </div>
    </StudentShell>
  );
}
