# Pending Configuration & Ambiguous Academic Rules

The following items were either not supplied in the source datasets/regulations or differ slightly between the local AJIET workflow and the VTU 2015 CBCS document. PerformAI preserves source data and exposes every item below as a configurable setting in `system_settings` / `assessment_templates` / `subjects`:

1. **Subject Credits (`subjects.credits`)**:
   - **Status**: Pending configuration (`NULL` / `credits_configured = False`).
   - **Impact**: SGPA and CGPA cannot be finalized until official subject credits are configured per subject. PerformAI displays `"Pending Credit Configuration"` by default and allows teachers/department settings to configure credits for any subject, immediately unlocking live SGPA/CGPA computation.
   - **Mandatory Non-Credit Courses**: `BICOK207` (Indian Constitution) and `BCS508` (Environmental Studies and E-waste Management) are flagged as non-credit per CBCS `15OB 7.2`. `BIDTK158` (Innovation & Design Thinking) and `BCS358D` (Data Analytics with Excel) credit status is also configurable.

2. **IA3 Recovery Eligibility Threshold (`assessment_templates.ia3_eligibility_threshold`)**:
   - **Status**: Not specified in supplied inputs (e.g., whether IA3 is open to all students, or only students scoring below a threshold such as 20/50 or 25/50 in IA1/IA2 average, or absentees).
   - **Handling**: Configurable threshold (default `None` = open/teacher-marked eligibility, or configurable numeric threshold e.g. `25.0` out of 50), while always preserving raw IA1, IA2, IA3 marks and recording `ia3_replacement_applied`.

3. **Practical / Lab External Passing Requirement (`15OB 5.1(b)` vs Demo CSV)**:
   - **Ambiguity**: VTU CBCS `15OB 5.1(b)` states 40% minimum in University Practical examination, whereas the supplied fictional demo CSV (`BCSL404`, `BAIL504`) applies `External_Pass_35_Rule` (35/100).
   - **Handling**: Configurable per assessment template (`external_min_pass_raw`: `35` default to match supplied marks sheet, switchable to `40` for strict CBCS practical enforcement). Both rules and the exact failure reason are displayed transparently.

4. **Provisional Grade on External Failure (`Provisional_Grade` vs Official CBCS `F`)**:
   - **Ambiguity**: In the supplied demo marks CSV, rows where `Overall_Total_100 >= 40` but `External_Marks_Raw_100 < 35` show a band letter like `D` or `E` in `Provisional_Grade` alongside `Provisional_Result = "Fail - external below 35/100"`. Under VTU CBCS `15OB 5` & `15OB 11`, any failed subject receives `F` (0 grade points) until cleared.
   - **Handling**: Both `provisional_grade` (mark-band indicator from CSV) and `official_grade` (`F` when any passing head fails) are stored and shown cleanly.

5. **Semester VI & 4th Year Curriculum**:
   - **Status**: Pending future supply. Schema supports Semesters 1–8 and Years 1–4 (`semesters.is_populated = False` for Sem 6–8).

6. **Similarly Spelled Teacher Profiles**:
   - `Mr. Saradh S Ravi` (`TCH008`), `Mr. Sharad Shandh Ravi` (`TCH010`), `Mr. Sharad Shandhi Ravi` (`TCH011`) and `Mrs. Namrutha Kumari` (`TCH018`), `Namratha Kumari` (`TCH029`) are preserved distinctly per instruction, with authorized profile/mapping correction tools in Teacher Settings.

7. **Google Gemini API Key (`GEMINI_API_KEY`)**:
   - **Status**: Must be supplied via `.env` at runtime. When unset, AI endpoints clearly indicate Gemini is unconfigured and fall back safely to deterministic context summaries.
