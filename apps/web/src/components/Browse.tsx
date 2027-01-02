import { FolderOpen } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import { ActionButton } from "./ui";

/** Opens the system's folder chooser (Finder on a Mac) and hands back the chosen path. */
export function Browse({ onPick, onError, label = "Browse" }: { onPick: (path: string) => void; onError: (msg: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <ActionButton
      icon={FolderOpen}
      busy={open}
      busyText="Choosing…"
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
      {label}
    </ActionButton>
  );
}
