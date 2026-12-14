import type { BlastRadiusNode } from "@diff-radius/core";
import { Component, type ReactNode, useLayoutEffect, useRef } from "react";
export function Delta({ file }: { file: BlastRadiusNode }) {
  return (
    <span className="delta">
      <span className="good">+{file.additions}</span>{" "}
      <span className="danger">−{file.deletions}</span>
    </span>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector("input")?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="bar">
        <h2>{title}</h2>
        <button type="button" onClick={close} aria-label="Close dialog">
          Esc
        </button>
      </div>
      {children}
    </dialog>
  );
}
export class Boundary extends Component<
  { children: ReactNode; label: string },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <div className="message" role="alert">
        Couldn’t display {this.props.label}.{" "}
        <button type="button" onClick={() => this.setState({ failed: false })}>
          Try again
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
