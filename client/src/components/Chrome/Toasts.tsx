import { useUIStore } from "../../stores/uiStore";
import styles from "./Chrome.module.css";

/** Passing messages: a copied link, an export, a refused upload. */
export const Toasts = () => {
  const toasts = useUIStore((state) => state.toasts);
  return (
    <div className={styles.toasts} role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={styles.toast} data-tone={toast.tone} data-leaving={toast.leaving}>
          {toast.message}
        </div>
      ))}
    </div>
  );
};
