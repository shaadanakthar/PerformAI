# Perform AI — Landing Page Design System

Centralized design tokens live in `frontend/src/styles/landingTokens.ts` (`LANDING_TOKENS`) and custom utility classes in `frontend/src/app/globals.css` scoped to `.landing-root`.

Student (`/student/*`) and Teacher (`/teacher/*`) dashboards preserve their separate color palettes and component styling and are isolated from `.landing-root`.

## 1. Color Tokens

| Token | Value | Usage |
| --- | --- | --- |
| `colors.background` | `#050505` | Landing canvas background |
| `colors.foreground` | `#FFFFFF` | Headlines, labels, active values |
| `colors.mutedForeground` | `rgba(255, 255, 255, 0.64)` | Supporting prose and secondary labels |
| `colors.accent` | `#D4FF3F` | Sole accent: primary CTA, hero risk score, active role card border, progress indicator, focus ring, recovery segment |
| `colors.accentForeground` | `#050505` | High-contrast label color inside `#D4FF3F` buttons (`~16.5:1` contrast) |
| `colors.hairline` | `rgba(255, 255, 255, 0.12)` | Section dividers and subtle diagram gridlines |
| `colors.glassSurface` | `rgba(255, 255, 255, 0.06)` | Frosted glass surface fill when `backdrop-filter` is supported |
| `colors.glassFallback` | `rgba(20, 20, 20, 0.9)` | Solid fallback when `backdrop-filter` is unsupported |
| `colors.glassBorder` | `rgba(255, 255, 255, 0.14)` | Glass panel outer border |

## 2. Typography

| Role | Font Family | Size / Weight / Tracking / Measure |
| --- | --- | --- |
| Display (`landing-display`) | Instrument Sans | Weight `500`, tracking `-0.03em` |
| Hero Headline | Instrument Sans | `88px` desktop (`44px` mobile), `line-height: 0.98` |
| Hero Emphasis (`before`) | Instrument Serif (italic) | Inline italic contrast inside the hero headline |
| Body | Inter | `18px`, `line-height: 1.6`, max measure `56ch` |
| Eyebrow / Section Labels (`landing-label`) | Inter | `12px`, uppercase, tracking `+0.08em` |

## 3. Layout & Spacing

- Base spacing unit: `8px` (`spacing.unit`)
- Container maximum width: `1200px` (`12`-column CSS Grid on desktop)
- Section vertical padding: `160px` desktop (`lg`), `96px` mobile
- Floating navigation height: `64px` (`h-16`)
- Minimum interactive touch target: `44px` (`min-h-[44px]` / `min-h-[48px]`)

## 4. Radii & Glass Recipe

- Radii: Navigation `20px`, Cards & Login panel `24px`, Buttons & Inputs `14px`
- Glass surface recipe: `backdrop-filter: blur(24px) saturate(140%)`, `border: 1px solid rgba(255, 255, 255, 0.14)`, `box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2)`, `background: rgba(255, 255, 255, 0.06)` (fallback `rgba(20, 20, 20, 0.9)`).
- Ambient lighting behind glass panels: chartreuse (`rgba(212, 255, 63, 0.18)`) and white (`rgba(255, 255, 255, 0.06)`), blurred `160px`.
