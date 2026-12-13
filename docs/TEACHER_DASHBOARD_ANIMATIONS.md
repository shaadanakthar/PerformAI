# Teacher Dashboard Motion & Animation Specification

This document specifies every intentional motion transition used across the PerformAI Teacher Workspace (`/teacher/*`). No decorative animations, parallax effects, or unprompted ambient motion are used.

## Motion Principles

- **Curve**: Exponential ease-out `[0.22, 1, 0.36, 1]` (`TEACHER_MOTION.easeOutExpo`) for crisp deceleration without bounce.
- **GPU Compositing Only**: Every interactive reveal and slide animates exclusively `transform` (`translateX` / `translateY` / `scale`) and `opacity`. Layout properties (`width`, `height`, `margin`, `padding`) are never animated.
- **Reduced Motion Compliance**: Every animated component reads `useReducedMotion()` from `framer-motion`, collapsing duration to `0` and omitting translation offsets when `prefers-reduced-motion: reduce` is enabled. CSS transitions are simultaneously neutralized via `@media (prefers-reduced-motion: reduce)`.

## Component Transitions

| Component | File | Trigger | Properties | Duration | Notes |
| --- | --- | --- | --- | --- | --- |
| Student Detail Drawer | `frontend/src/components/teacher/StudentDetailDrawer.tsx` | Student row selection / Escape / Close | `opacity` (backdrop), `transform: translateX(24px -> 0)` (panel) | `260ms` (`0ms` reduced) | Restores focus to triggering element on close. |
| Command Palette (`Cmd/Ctrl+K`) | `frontend/src/components/TeacherShell.tsx` | `Cmd+K` / `Ctrl+K` / Header button / Escape | `opacity`, `transform: scale(0.98 -> 1)` | `160ms` (`0ms` reduced) | Traps Escape, restores trigger focus on close. |
| Mobile Sidebar Drawer | `frontend/src/components/TeacherShell.tsx` | Mobile menu button / backdrop click / Escape | `opacity`, `transform: translateX(-16px -> 0)` | `200ms` (`0ms` reduced) | Accessible mobile sheet below `lg` (`1024px`). |
| Ivory Selected Student Panel | `frontend/src/app/teacher/page.tsx` | Clicking student row or mobile card | `opacity`, `transform: translateY(6px -> 0)` | `220ms` (`0ms` reduced) | Smoothly refreshes content without height jitter. |
| Modal Dialogs (Interventions / Review / Outcome) | `frontend/src/app/teacher/interventions/page.tsx` | Modal open / close / Escape | `opacity`, `transform: translateY(8px -> 0)` | `180ms` (`0ms` reduced) | Paired with backdrop fade. |
| Row Hover & Focus States | Teacher Tables & Kanban Cards | Pointer hover / keyboard `:focus-visible` | `background-color`, `border-color` | `150ms` ease | Saffron `#F4B223` focus ring, `#124855` hover row. |
