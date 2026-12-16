import { FolderOpen } from "lucide-react";
import { useState } from "react";
import { api } from "../api";

/** Opens the system's folder chooser (Finder on a Mac) and hands back the chosen path. */
export function Browse({ onPick, onError, label = "Browse" }: { onPick: (path: string) => void; onError: (msg: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      disabled={open}
      onClick={async () => {
        setOpen(true);
        try {
          const { path } = await api.post<{ path: string | null }>("/pick-folder");
          if (path) onPick(path);
        } catch (e) {
          onError(e instanceof Error ? e.message : String(e));
        } finally {
          setOpen(false);
        }
      }}
    >
      <FolderOpen size={14} aria-hidden="true" /> {open ? "Choosing…" : label}
    </button>
  );
}
