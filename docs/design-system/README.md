# Članarina

Članarine, uplate i ulaz za male teretane.

Članarina is a membership, payment and check-in app for small gyms and clubs in Bosnia and Herzegovina. It has three surfaces that share this system:

| Surface | Who | Device | Layout |
| --- | --- | --- | --- |
| Owner web app | gym owner, admin | desktop browser, sometimes phone | sidebar + content, cards on `bg` |
| Reception | receptionist | desk PC (often 1366 × 768) + USB 2D scanner, optional TV | full width, scan field always on top |
| Member app | members | phone, installed as a PWA (360–430 px wide) | one column, bottom tab bar |

The mockups this system was taken from: [Članarina – Gym App Mockups](https://claude.ai/artifact/BVjiJS5cwzu7AEchhBRNC3) (design A, "Svjetlo").

## Content fundamentals

**Name.** "Članarina" is the brand: the logo and product name stay Bosnian in both languages. In English the brand can be followed by the tagline "Gym membership & check-in". Everything in code (repo `gym-membership`, packages `@gym/*`, routes, database) is English.

**Languages.** The app is fully bilingual: Bosnian (default, Latin script) and English. Every string exists in both translation files under the same English key, and each user picks their language. Emails, push messages and PDFs follow the recipient's language. Design for the longer language: Bosnian text is often 20–30% longer, so no fixed-width buttons or labels.

**Voice.** Friendly and short, like a good receptionist, in both languages.

- Bosnian addresses members with **ti**: "Pokaži ovaj kod radniku na recepciji." "Vidimo se na treningu!" English uses plain "you": "Show this code at reception." "See you at training!"
- Staff screens stay neutral and direct: "Evidentiraj uplatu", "Čekaju aktivaciju".
- Say what happened and what to do next: "Članarina je istekla 1. 12. Recepcija te čeka." Not "Greška 403".

**Buttons are verbs**: "Potvrdi uplatu" / "Confirm payment", "Aktiviraj i naplati 50 KM" / "Activate and charge KM 50", "Skeniraj sljedećeg" / "Scan next". Never "OK", "Da", "Submit".

**Formats** (always these, chosen by the user's language):

| What | Bosnian | English |
| --- | --- | --- |
| Money (always KM) | 7.450,00 KM · 50 KM | KM 7,450.00 · KM 50 |
| Date | 1. 12. 2026. | 1 Dec 2026 |
| Short date | 22. 12. | 22 Dec |
| Time | 18:12 (24-hour) | 18:12 (24-hour) |
| Relative | Danas, Juče, Prije 12 dana | Today, Yesterday, 12 days ago |
| Member number | MBR-0412 (`code` style) | MBR-0412 |

**Status words** are fixed and always paired with their colour (see StatusBadge):

| Status | Bosnian | English |
| --- | --- | --- |
| active | Aktivan | Active |
| expiring | Ističe uskoro | Expiring soon |
| unpaid | Neplaćeno | Unpaid |
| frozen | Zamrznuto | Frozen |
| pending | Čeka aktivaciju | Pending activation |

## Visual foundations

**Colour.** One brand colour, teal `accent`, on calm neutrals. Teal marks what is clickable, selected or new. Status colours (`ok`, `warn`, `danger`) are reserved for membership and payment state; never use them for decoration.

- Text: `ink` for primary, `text2` for labels, `muted` for helper text. `muted2` is for icons and placeholders only.
- Surfaces: `bg` behind everything, `surface` for cards, `subtle`/`subtle2` for quiet fills.
- Big result panels (kiosk, reception card) use the `-bg2` / `-line` / `-dot` set of their status.
- QR codes and barcodes always sit on `qr-paper` with `qr-ink`, in both themes, with a quiet zone of at least 8 px. Scanners need the contrast.

**Themes.** Light ("Svijetla") and dark ("Tamna"). The app follows the device setting, with a manual switch in the owner menu and the member profile. The entrance TV screen defaults to dark. Every pair in this system meets 4.5:1 for text in both themes.

**Type.** Space Grotesk for titles and numbers (`display`, `title-1`, `title-2`, `metric`), Inter for everything else. Inputs on phones are 16 px so iPhones don't zoom. Member numbers and codes use the `code` style.

**Space and shape.** 4 px base: `space-1` to `space-10`. Cards use `radius-lg` (14 px) with a 1 px `border` and no shadow; phone cards and kiosk panels use `radius-xl`. Shadows (`shadow-overlay`) are only for things that float: dialogs, toasts, menus.

**Touch and screens.**

- Anything tappable is at least `tap-min` (44 px), tab bar items 48 px.
- The member app must work from `phone-min` (360 px).
- The reception screen must fit `reception-min` (1366 × 768) without scrolling, with the scan field always focused.

## Iconography

Line icons, 2 px stroke, round joins, 20 px in lists and tab bars, 16–18 px inside buttons, drawn in `currentColor`. In code use **Lucide** (it ships with shadcn/ui); the components here inline the few paths they need (home, scan, activity, user, check, alert, info, users, x). Icons support a word, they don't replace it. The only exception is the theme toggle, which has an `aria-label`. No emoji in the interface.

**Logo.** There is no logo yet. Until there is one, use the "Č" monogram: the letter in Space Grotesk 700 on an `accent` rounded square (`radius-md`), with the gym's own name next to it. When the app serves several gyms, each gym's name (and later its logo) replaces "[Naziv teretane]".

## Accessibility

- Status is never colour alone: a word, or an icon plus a word.
- Every input has a visible label; errors are linked to it with `aria-describedby`.
- Focus is a 2 px `accent` outline with 2 px offset on every interactive element.
- Live results (reception card, entrance screen) are `aria-live="polite"`.
- Respect `prefers-reduced-motion`: spinners and skeleton pulses stop.

## Building with it

The tokens map one-to-one onto Tailwind + shadcn/ui CSS variables: put each colour token in `:root` and `[data-theme="dark"]` (or `.dark`), and point Tailwind's theme colours at them (`accent: 'var(--accent)'`). Spacing and radius tokens become the Tailwind spacing and radius scale. The React components in this system are the reference for states and markup. Rebuild them with shadcn primitives and keep the class names, states and copy.

Destructive actions (storno, rejecting a registration, blocking a card, deleting an account, letting someone in without payment) always go through ConfirmDialog, and money-related ones require a reason.
