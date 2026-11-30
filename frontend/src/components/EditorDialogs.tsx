import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.getClientRects().length > 0);
}

export function EditorDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLElement>('[data-autofocus], button, input, textarea, [tabindex]:not([tabindex="-1"])')?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".confirm-dialog, .lightbox")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusableElements(dialog);
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (!firstItem || !lastItem) return;
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) window.requestAnimationFrame(() => previous.focus());
    };
  }, []);

  return (
    <div className="editor-layer">
      <div className="editor-scrim" aria-hidden="true" onClick={() => onCloseRef.current()} />
      <section ref={dialogRef} className="editor-dialog" role="dialog" aria-modal="true" aria-label="编辑 Memo">
        {children}
      </section>
    </div>
  );
}

export function UnsavedChangesDialog({
  onContinue,
  onDiscard,
  onSaveAndClose,
}: {
  onContinue: () => void;
  onDiscard: () => void;
  onSaveAndClose: () => void | Promise<void>;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onContinue();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = focusableElements(dialog);
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (!firstItem || !lastItem) return;
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      previous?.focus();
    };
  }, [onContinue]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSaveAndClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dialog-backdrop">
      <div ref={dialogRef} className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="unsaved-title" aria-describedby="unsaved-description">
        <span className="dialog-eyebrow">未保存</span>
        <h2 id="unsaved-title">保存未完成的更改？</h2>
        <p id="unsaved-description">离开编辑器会丢失尚未保存的正文和标签。</p>
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={onContinue}>继续编辑</button>
          <button type="button" className="text-button danger" onClick={onDiscard}>放弃更改</button>
          <button type="button" className="primary-button" onClick={() => void save()} disabled={saving}>
            {saving ? "保存中…" : "保存并关闭"}
          </button>
        </div>
      </div>
    </div>
  );
}
