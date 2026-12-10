# Design review

The standard check for every pull request that changes a screen. Go through each item in the browser, then put the filled list in the PR body: ✓, or the reason why not.

## 1. Tokens

- [ ] Only `public/styles/tokens.css` variables are used.
- [ ] No hex, `rgb()` or `hsl()` colour outside `tokens.css`.
- [ ] Pastels only on dark surfaces; the `-dark` variants on light ones.

## 2. Contrast

- [ ] Body text is at least 4.5:1 (WCAG AA).
- [ ] Large text and icons are at least 3:1 (WCAG AA).
- [ ] Every text and background pair you added is checked, including `code`, chips, disabled text and placeholder text.
- [ ] No light text on a light surface, and no dark text on a dark one.

## 3. Buttons

- [ ] Every button uses the shared class and the padding token.
- [ ] Every button is at least 44px high.
- [ ] Every state was seen in the browser: hover, focus-visible, active, disabled, busy.

## 4. Layout

- [ ] The admin main area uses the full width.
- [ ] No sideways page scroll at 390, 768, 1024 and 1512px.
- [ ] Wide tables scroll inside their card.

## 5. Feedback

- [ ] Every action shows a busy state, then a success or error message.
- [ ] Destructive actions ask first.
- [ ] Every list has an empty state that says the next step.
- [ ] Live status is visible.

## 6. Consistency with the demo

- [ ] Same fonts: display for titles and numbers, mono for labels.
- [ ] Same card radius.
- [ ] Pill buttons.
- [ ] Tiles with a coloured top border.
- [ ] A dark hero card.

## 7. Accessibility

- [ ] The screen works with the keyboard only.
- [ ] Focus is visible.
- [ ] Every input has a label.
- [ ] The active tab has `aria-current`.
- [ ] Messages have `role="status"` or `role="alert"`.
- [ ] `prefers-reduced-motion` is respected.

## 8. Language

- [ ] Admin and sign-in screens are in English, in sentence case, with short copy.
- [ ] Demo screens are PT|EN.

## 9. Evidence in the PR

- [ ] Screenshots of each changed screen at 1512 and 390px (and 1024px when the layout changes).
- [ ] Each screen is shown both in the empty state and with data.
- [ ] This checklist is filled in the PR body, with ✓ or the reason for each item.
