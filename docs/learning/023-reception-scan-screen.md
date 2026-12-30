# 023 · The reception scan screen

**In one sentence:** `/reception` turns the desk PC into a check-in point. The PC is set up once as a device. After that, every code the USB scanner "types" goes to `POST /checkins/scan`, and the answer is shown as a big coloured card. Staff can let a denied member in anyway with a reason.

```mermaid
flowchart LR
  scanner[USB scanner types code + Enter] --> field{where is the focus?}
  field -->|scan field| queue[queue the code]
  field -->|a button| pull[first key pulls focus back] --> queue
  field -->|another field, e.g. the reason| burst[fast burst + Enter caught: field restored, dialog closed] --> queue
  queue --> one[one request at a time: POST /checkins/scan]
  one --> card[result card · aria-live]
  one -->|DEVICE_NOT_PAIRED| setup[set-up screen]
  one -->|network error| retry[No connection, scan again]
  card -->|denied, stored| letin[Let in anyway → reason → POST /checkins/:id/override]
```

## Terms

- **Keyboard wedge:** a USB scanner pretends to be a keyboard. It "types" the code and presses Enter. The only difference from a person is speed: a scanner sends keys a few milliseconds apart, while people need well over 30 ms per key.
- **Capture phase:** a key event travels from `window` down to the focused element, then back up. A listener in the capture phase sees the key first and can stop it before the focused field or its form reacts.
- **Device cookie:** `gym_device`, set when the owner sets up this PC (learning note 018). Scans prove the gym with it. Overrides use the staff session, because a person decides them.
- **`aria-live="polite"`:** screen readers read new content in this area without moving the focus, so the result is announced while the scan field stays focused.
- **Idempotency key:** every scan gets a fresh random key. If the network drops and the code is scanned again, the server answers `repeat` rather than using a second visit.

## Walk-through

1. **`app/(reception)/reception/page.tsx`:**
   - lets in only owner and reception (`requireArea('reception')`);
   - renders `ReceptionScreen` with `mayPair` for the owner.
2. **`features/checkins/api.ts`:**
   - `useCurrentDevice` (`GET /devices/current`; 401 means "not set up");
   - `usePairThisPc` (`POST /devices`, kind `reception_pc`);
   - `scanCode` and `useOverride`.
3. **`use-scanner.ts`:**
   - keeps the field focused and sends the code on Enter;
   - queues codes so a fast scanner never loses one;
   - pulls a scan that starts on a button back into the field. Space is never pulled, so buttons still work from the keyboard, and tabbing to a button still works;
   - watches every other field in the capture phase, also while a dialog is open. Four or more keys under 30 ms apart, ending in Enter, count as a scan: the Enter is stopped, the field is put back as it was, and the code is queued. The screen then closes the dialog.
4. **`entry-view.ts`:**
   - `entryTone` turns a scan answer into one of ok · warn · denied · pending · repeat · unknown;
   - `RESULT_WORD` gives each tone its word, so the status is never colour alone;
   - `mayLetIn` allows the override button only for a stored denial with a member.
5. **`entry-card.tsx`:** the card shows:
   - the tone's `-bg2` / `-line` / `-dot` colours and the result word;
   - initials (no photos yet), name, member number and `StatusBadge`;
   - the reason in the user's language, the plan and visits left.
6. **`override-dialog.tsx`:** `ConfirmDialog` with the shared `overrideCheckinSchema` reason and a fresh idempotency key.
7. **`reception-screen.tsx`:** composes the above. **`recent-checkins.tsx`** shows today's last five check-ins from `GET /checkins` (learning note 024), refreshed after every scan and every 30 seconds.

## Why this way

- **A queue instead of disabling the field** while a request runs: a member scanning right behind another must never be dropped.
- **Pull focus back only on the first key** instead of after every blur: keyboard users can still reach "Let in anyway", and a scan never lands on a button.
- **Recent scans from the server, not from memory:** the list survives a reload, and two desks see the same entries. It shows only stored check-ins: unknown codes, repeats and lost connections appear on the big card only. Until Socket.IO arrives, another desk's scan shows up within 30 seconds.

## What could go wrong

- **A scan while the "Let in anyway" dialog is open:** the UI review caught this in the first version. The scan typed into the reason field, its Enter confirmed the override, and the wrong person was let in. Now burst detection stops it. Covered by `use-scanner.test.tsx` › "catches a scan that lands in another field…" and `reception-screen.test.tsx` › "closes the let-in dialog…".
- **Focus lost to a button, and the scanner's Enter clicks it:** the first character pulls focus back. Covered by `use-scanner.test.tsx`.
- **Two scans in flight at once:** they run one after the other ("sends scans one after the other…").
- **The PC is revoked while open:** the next scan answers `DEVICE_NOT_PAIRED` and the screen goes back to set-up ("goes back to the set-up screen…").
- **The screen doesn't fit the desk:** `apps/e2e/tests/reception.spec.ts` checks the page height at 1366×768 in every language, and runs axe.

## Exercise

Add a "Clear" button that empties the result card and the recent list, for a shift change. It needs a verb as its label in both `bs.json` and `en.json`, and focus must go back to the scan field afterwards. Write the component test first.
