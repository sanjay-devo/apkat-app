# apkat Admin — Responsive UI/UX Specification

Status: Implemented baseline
Reference: `chatgpt-DESIGN.md` supplied for this project
Scope: Admin web dashboard, login, all data views, forms, tables, dialogs and navigation

## 1. Design direction

Use a quiet, monochrome product interface. The UI must feel like a focused native product rather than a promotional website. Keep color reserved for meaningful status and feedback. Preserve all existing dashboard workflows, Firebase paths, permission semantics and audit behavior.

### Core principles
- Near-black ink on near-white canvas in light mode.
- True black page canvas and charcoal surfaces in dark mode.
- Platform system font stack; do not load a custom font.
- Full-pill primary and secondary buttons, normally 44px high.
- Neutral surfaces, thin separators, restrained shadows and clear hierarchy.
- Status colors are semantic only: info, success, danger and warning.
- Mobile navigation becomes a drawer; desktop keeps a collapsible sidebar.
- Content must reflow without horizontal page overflow at every supported viewport.

## 2. Design tokens

Tokens live in `css/tokens.css`.

| Token | Light | Dark |
|---|---|---|
| Canvas | `#fcfcfc` | `#000000` |
| Surface | `#ffffff` | `#212121` |
| Soft surface | `#f3f3f3` | `#2f2f2f` |
| Strong control | `#0d0d0d` | `#ffffff` |
| Primary text | `#0d0d0d` | `#ffffff` |
| Secondary text | `#5d5d5d` | `#cdcdcd` |
| Border | `#e8e8e8` | white at 10% |
| Info | `#0285ff` | `#0285ff` |
| Success | `#00a240` | `#00a240` |
| Danger | `#e02e2a` | `#e02e2a` |
| Warning | `#e25507` | `#e25507` |

Typography:
- Product body: platform system sans-serif, 16px / 24px desktop baseline.
- Page title: 24px / 28px, regular-to-medium hierarchy.
- Buttons: 14px / 20px, weight 600.
- Captions: 12px / 16px.
- Use tabular numerals for counts and metrics.
- Allow browser zoom and OS text scaling; never clip enlarged text.

Shape and controls:
- Buttons: 9999px radius, 44px minimum height.
- Sidebar rows: 36px desktop baseline, 44px touch-friendly on compact layouts.
- Cards: 12–16px radius.
- Inputs: 44px minimum height, neutral surface and visible focus ring.
- Use semantic status badges; avoid decorative colored badges.

## 3. Responsive breakpoints

Breakpoints are layout transitions, not device detection.

| Range | Layout behavior |
|---|---|
| 1600px and wider | Wide desktop; 280px sidebar, generous content spacing, content max width 1600px |
| 1181–1599px | Desktop; collapsible 260px sidebar and centered content |
| 901–1180px | Compact desktop / landscape tablet; 232px sidebar and tighter page gutters |
| 641–900px | Tablet; off-canvas navigation drawer, full-width main content |
| 381–640px | Mobile; compact top bar, single-column content, stacked page actions and bottom-sheet dialogs |
| 320–380px | Small mobile; reduced gutters, wrapping labels and no fixed-width content |

## 4. Application shell

### Desktop
- Persistent left sidebar with brand, navigation, active route, pending count and account actions.
- Sidebar can collapse to an icon rail; persist the preference locally.
- Sticky top bar contains current page title, connection state and theme control.
- Main content remains centered and capped to avoid overly long line lengths.

### Tablet and mobile
- Sidebar becomes an off-canvas drawer with a dimmed scrim.
- Menu button remains at least 44px.
- Close drawer after selecting a route; Escape closes it.
- Main content uses safe-area-aware horizontal and bottom padding.
- Sticky top bar remains compact and must not obscure content.
- Do not use desktop collapsed-rail behavior on mobile.

## 5. Page and component behavior

### Overview and metrics
- Use auto-fit metric cards; two columns on mobile when each card remains readable.
- Fall back to one column on very narrow viewports if content needs it.
- Keep large metrics readable and use tabular numerals.

### Users, devices, permissions and logs
- Tables remain semantic and can scroll horizontally inside their own container.
- Never cause the entire document to scroll horizontally.
- Keep table toolbar controls wrapping; search expands to available width on mobile.
- Preserve clear row actions and keyboard access.
- Permission cards use auto-fit grids and collapse to one column when space is constrained.

### User profile and Shared Data
- Profile tabs scroll horizontally without wrapping or compressing labels.
- Shared-data records wrap long IDs, emails and file metadata.
- Use one-column definition lists on narrow mobile screens.
- Do not imply OS permission grant equals data-sharing consent.

### Forms
- Two columns on wide screens, one column on mobile.
- Inputs and textareas stay within their grid cells.
- Labels, errors and helper text remain visible at 200% zoom.
- Primary actions remain reachable and never overlap content.

### Dialogs and sheets
- Desktop dialogs are centered with bounded width and height.
- On small screens, dialogs become bottom sheets with rounded top corners.
- Dialog body scrolls independently; header and footer remain reachable.
- Respect safe areas and the on-screen keyboard.
- Preserve focus trapping, Escape behavior and focus restoration.

### Feedback
- Toasts stay inside the viewport and above safe-area insets.
- Loading, empty, offline, success and error states must remain distinguishable.
- Never show a success state before the underlying operation succeeds.

## 6. Light and dark themes

- Theme preference supports system, light and dark.
- Apply theme before first paint to avoid a flash.
- Dark mode uses strict surface inversion: white primary button with dark text.
- Status colors retain semantic meaning with readable contrast.
- Borders, muted text, focus indicators, disabled controls, overlays and skeletons must remain visible in both themes.

## 7. Accessibility and interaction

- Keyboard navigation and visible focus for every interactive element.
- Use semantic landmarks, labels, button names, table headers and dialog roles.
- Touch targets should be at least 44px for primary controls; aim for 48px where practical.
- Do not communicate status through color alone; include text or an icon with an accessible name.
- Respect `prefers-reduced-motion`.
- Maintain readable contrast and support 200% browser zoom without content loss.
- Avoid hover-only interactions; all actions must work with touch and keyboard.

## 8. Safe areas and device behavior

- Support viewport widths down to 320 CSS pixels.
- Support portrait and landscape orientation.
- Use `100dvh` with a `100vh` fallback for mobile browser chrome.
- Respect `env(safe-area-inset-*)` for notches, home indicators and edge-to-edge layouts.
- Keep modal and drawer scrolling contained.
- Avoid fixed element overlap with browser toolbars and the virtual keyboard.

## 9. Performance and implementation constraints

- Keep the existing plain HTML, CSS and ES module architecture; no build step or new runtime dependency is required.
- Prefer CSS grid/flexbox and existing component primitives.
- Avoid layout shifts; reserve space for dynamic feedback and status.
- Keep transitions short and disable nonessential motion when reduced motion is requested.
- Do not change Firebase schema, authorization or business logic as part of visual-only work.

## 10. Verification checklist

Before release, manually verify at:
- 320×568, 360×800, 390×844 and 430×932 mobile sizes.
- 768×1024 tablet portrait and 1024×768 tablet landscape.
- 1280×800 laptop and 1440×900 desktop.
- 1920×1080 wide desktop.
- Light and dark themes.
- Browser zoom 200% and OS text scaling.
- Keyboard-only navigation and reduced-motion mode.

Acceptance criteria:
- No page-level horizontal overflow.
- Drawer, tabs, forms, tables and dialogs remain usable at small widths.
- All controls remain reachable and have visible focus.
- No text truncation that hides essential permission, consent or device state.
- Existing dashboard actions and Firebase workflows remain unchanged.
