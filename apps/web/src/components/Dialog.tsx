import { useEffect, useRef, type ReactNode } from "react";

export function Dialog({
  label,
  onClose,
  children,
  className = "",
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className={`fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none overflow-auto bg-transparent p-0 text-charcoal backdrop:bg-stone-950/45 ${className}`}
    >
      {children}
    </dialog>
  );
}
