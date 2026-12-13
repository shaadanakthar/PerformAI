# Perform AI — Landing Page Animations

All landing animations share the cubic-bezier easing curve `cubic-bezier(0.22, 1, 0.36, 1)` (`LANDING_TOKENS.motion.ease`) and respect `@media (prefers-reduced-motion: reduce)` and `usePrefersReducedMotion()`.

| # | Animation Name | Trigger | Duration | Easing | Reduced-Motion Behaviour |
| --- | --- | --- | --- | --- | --- |
| 1 | Navigation compression & deeper blur (`LandingNav`) | Window scroll `> 40px` (`passive` listener) | `300ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Instant layout switch (`landing-motion` disables transitions) |
| 2 | Hero headline word-by-word reveal (`HeroSection`) | Initial mount | `600ms` (`60ms` stagger per word) | `cubic-bezier(0.22, 1, 0.36, 1)` | Renders immediately at full opacity without vertical offset |
| 3 | Hero demonstration panel float (`landing-hero-float`) | Continuous idle loop (`8px` vertical drift) | `6s` infinite ease-in-out | `ease-in-out` | Animation disabled (`animation: none`) |
| 4 | Risk number count-up (`HeroSection`) | Demonstration panel enters viewport (`requestAnimationFrame`) | `900ms` (`0 -> 82`) | Cubic ease-out (`1 - (1 - t)^3`) | Immediately displays `82` |
| 5 | Sequential factor bar fill (`HeroSection`) | Demonstration panel enters viewport | `650ms` (`120ms` stagger per bar) | `cubic-bezier(0.22, 1, 0.36, 1)` | Immediately renders target widths (`68%`, `42%`, `55%`) |
| 6 | Hero panel scroll parallax (`HeroSection`) | Scroll through hero (`useScroll` + `useTransform`) | Continuous transform only | Linear scroll-linked | Parallax transform fixed to `[0, 0]` |
| 7 | Section fade-and-rise on entry (`HowItWorksSection`, `RoleGateSection`) | `IntersectionObserver` (`whileInView`, one-time) | `600ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Opacity reveal (`120ms`) without vertical translation |
| 8 | Sticky storytelling visual emphasis (`HowItWorksSection`) | Center-viewport `IntersectionObserver` (`rootMargin: -35%`) + sticky step fade | `450ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Opacity fades (`100ms`) without vertical slide |
| 9 | Story progress-line fill (`HowItWorksSection`) | Scroll progress across `#how-it-works` (`scaleY`) | Continuous `scaleY` transform | Scroll-linked (`useScroll`) | Steps discreetly based on active step ratio |
| 10 | Role-card hover lift (`RoleGateSection`) | Pointer hover (`-6px` Y translation) | `180ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Transition disabled |
| 11 | Cursor-following glass highlight (`.landing-glass-cursor`) | Mouse pointer move (`--mx`, `--my` CSS variables; disabled on touch) | `180ms` opacity fade | `cubic-bezier(0.22, 1, 0.36, 1)` | Pseudo-element hidden cleanly |
| 12 | Role selection card expansion (`RoleGateSection`) | Selecting Teacher or Student role (`scale: 1.015`, `#D4FF3F` border) | `550ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Instant border state without scaling |
| 13 | Unselected role card fade (`RoleGateSection`) | Role selection active (`opacity: 0.3`, non-interactive) | `550ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Fast opacity transition (`120ms`) |
| 14 | Login panel slide-up (`RoleGateSection`) | Role selected (`AnimatePresence` mount `y: 24 -> 0`) | `500ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Simple `150ms` opacity fade |
| 15 | Role-switch reverse transition (`RoleGateSection`) | `"Not a teacher/student? Switch"` or mismatch switch button | `500ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Simple `150ms` opacity fade |
| 16 | Successful login transition (`RoleGateSection`) | Authenticated `POST /auth/login` response (`scale: 1.03` before route push) | `260ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | Navigates immediately without scaling delay |
