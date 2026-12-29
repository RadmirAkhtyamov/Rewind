import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { T } from "./ui";
export function Modal({
  heading,
  close,
  children,
  t,
  busy = false,
}: {
  heading: string;
  close: () => void;
  children: ReactNode;
  t: T;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog
      .querySelector<HTMLInputElement>(".commands input,.saveShot input")
      ?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (!busy) close();
      }}
      aria-label={heading}
    >
      <div className="dialogTitle">
        <h3>{heading}</h3>
        <button title={t("Закрыть", "Close")} disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
